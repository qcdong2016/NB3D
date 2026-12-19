import { sceneComponentExtensions } from "./component-extensions";
import { t } from "../i18n";
import { text } from "../text";
import { expect, integer, list, number, record, string } from "./document-values";
import { SceneReferences, isAssetProperty, type SceneAssets } from "./scene-references";
import { isAssetReference } from "../assets/reference";
import { assignable, reflectedFields } from "../inspector/reflected-fields";
import { equalScriptValues, isScriptValue, type ScriptAttachment } from "../scripts/schema";
import { nativeComponentReference, referencedComponent, sameScriptType, type ScriptFieldValue } from "../scripts/references";
import { composeTransform, serializeTransform, type DocumentTransform } from "./document-transform";

export const documentSuffix = { scene: ".scene", prefab: ".prefab" } as const;
export type DocumentKind = keyof typeof documentSuffix;
export const documentVersion = 10;
export type NodeUid = `nid://${string}`;

function isNodeUid(value: unknown): value is NodeUid {
	return typeof value === "string" && /^nid:\/\/[0-9a-f]{12}$/.test(value);
}

export function documentKind(path: string): DocumentKind | undefined {
	const lower = path.toLowerCase();
	if (lower.endsWith(documentSuffix.scene)) return "scene";
	if (lower.endsWith(documentSuffix.prefab)) return "prefab";
}

export function isDocumentPath(path: string) {
	return documentKind(path) !== undefined;
}

export function componentTypes() {
	const types: Record<string, new () => Component> = Object.create(null);
	for (let i = 0; i < VibeRegistry.count(); i++) {
		const type = VibeRegistry.at(i);
		if (!type || !type.editorComponent || !assignable(type, "Component")) continue;
		const constructor = Reflect.get(globalThis, type.name);
		if (typeof constructor === "function") types[type.name] = constructor;
	}
	return types;
}

function propertyScalar(value: unknown): value is string | number | boolean {
	return typeof value === "string" || typeof value === "boolean" ||
		(typeof value === "number" && Number.isFinite(value));
}

function readValueProperties(node: Node, index: number, component: Component, fields: ReturnType<typeof reflectedFields>) {
	const properties = JSON.parse(node.componentProperties(index)) as Record<string, unknown>;
	for (const field of fields) {
		if (field.resource || field.sceneObject || Object.hasOwn(properties, field.name)) continue;
		const value: unknown = Reflect.get(component, field.name);
		if (propertyScalar(value) || (Array.isArray(value) && value.every(propertyScalar))) properties[field.name] = value;
	}
	return properties;
}

function compareNodeUids(left: NodeUid, right: NodeUid) {
	return left < right ? -1 : left > right ? 1 : 0;
}

function children(node: Node) {
	return Array.from({ length: node.childCount() }, (_, i) => node.child(i))
		.filter((child): child is Node => Boolean(child?.editorVisible()));
}

export interface SavedDocument {
	version: number;
	root: NodeUid;
	objects: SavedObject[];
}

export function serializeDocument(root: Node, assets: SceneAssets, resources = new SceneReferences(),
	rememberIds = true): SavedDocument {
	const nodes: { node: Node; parent?: Node; order?: number }[] = [{ node: root }];
	for (const { node } of nodes)
		children(node).forEach((child, order) => nodes.push({ node: child, parent: node, order }));

	const ids = new Map<number, NodeUid>();
	const taken = new Set<NodeUid>();
	for (const { node } of nodes) {
		const previous = resources.documentIds.get(node.id());
		if (!previous || taken.has(previous)) continue;
		ids.set(node.id(), previous);
		taken.add(previous);
	}
	for (const { node } of nodes) {
		if (ids.has(node.id())) continue;
		let uid: NodeUid;
		do { uid = `nid://${Filesystem.randomToken().slice(0, 12)}`; } while (taken.has(uid));
		ids.set(node.id(), uid);
		taken.add(uid);
	}
	const reference = (node: Node | undefined) => node ? ids.get(node.id()) ?? null : null;
	const types = componentTypes();
	const scratch = new Node();
	const defaults = new Map<string, Record<string, unknown>>();
	const fieldsByType = new Map<string, ReturnType<typeof reflectedFields>>();

	function componentDefaults(type: string, fields: ReturnType<typeof reflectedFields>) {
		let properties = defaults.get(type);
		if (!properties) {
			const index = scratch.componentCount();
			const constructor = types[type as keyof typeof types];
			const component = constructor && scratch.createComponent<Component>(constructor);
			expect(component, t(text.unknownComponent) + " " + type);
			properties = readValueProperties(scratch, index, component, fields);
			defaults.set(type, properties);
		}
		return properties;
	}

	function saveField(value: ScriptFieldValue) {
		if (value === null || isScriptValue(value)) return value ?? undefined;
		const node = reference(value.node);
		if (!node || (value.component && !referencedComponent(value))) return undefined;
		if (value.script) {
			const siblings = resources.scripts(value.node).filter(script => sameScriptType(script, value.script!));
			const occurrence = siblings.indexOf(value.script);
			return occurrence < 0 ? undefined : { node, script: value.script.script, occurrence: occurrence || undefined };
		}
		return { node, component: value.component, occurrence: value.occurrence || undefined };
	}

	function serializeComponent(node: Node, index: number) {
		const type = node.componentType(index);
		const component = node.component(index);
		expect(component, t(text.invalidComponentProperties));
		let fields = fieldsByType.get(type);
		if (!fields) fieldsByType.set(type, fields = reflectedFields(type, () => true));
		const properties = readValueProperties(node, index, component, fields);
		const standard = componentDefaults(type, fields);
		for (const key of Object.keys(properties))
			if (JSON.stringify(properties[key]) === JSON.stringify(standard[key])) delete properties[key];
		const values = component as unknown as Record<string, unknown>;
		for (const field of fields) {
			if (field.resource) {
				const saved = resources.assetProperty(node, index, field, values[field.name], assets.sourceReference);
				if (saved !== undefined) properties[field.name] = saved;
			} else if (field.sceneObject) {
				const saveObject = (value: unknown) => {
					if (value instanceof Node) return saveField({ node: value });
					if (!(value instanceof Component)) return;
					const owner = value.getNode();
					const target = owner && nativeComponentReference(owner, value.nodeIndex());
					return target && saveField(target);
				};
				const value = values[field.name];
				const saved = field.collection && Array.isArray(value) ? value.map(item => saveObject(item) ?? null) : saveObject(value);
				if (saved !== undefined && (!Array.isArray(saved) || saved.length)) properties[field.name] = saved;
			}
		}
		const state = sceneComponentExtensions().get(type)?.save?.(node, index, component, { assets, resources, reference });
		return {
			type,
			properties: Object.keys(properties).length ? properties : undefined,
			state: state && Object.values(state).some(value => value !== undefined) ? state : undefined,
		};
	}

	const objects: SavedObject[] = [];
	nodes.sort((left, right) => compareNodeUids(ids.get(left.node.id())!, ids.get(right.node.id())!));
	for (const { node, parent, order } of nodes) {
		const id = ids.get(node.id())!;
		objects.push({
			type: "Node",
			id,
			parent: reference(parent) ?? undefined,
			order: order || undefined,
			name: node.name() || undefined,
			layer: node.layer || undefined,
			...serializeTransform(node.local()),
		});
		for (let index = 0; index < node.componentCount(); index++)
			objects.push({ node: id, ...serializeComponent(node, index) });
		for (const attachment of resources.scripts(node)) {
			const definition = assets.scriptDefinition?.(attachment.script);
			const values = Object.fromEntries(Object.entries(attachment.values).flatMap(([name, value]) => {
				const field = definition?.properties.find(property => property.name === name);
				const saved = equalScriptValues(value, field?.default) ? undefined : saveField(value);
				return saved === undefined ? [] : [[name, saved]];
			}));
			objects.push({ type: "Script", node: id, script: attachment.script,
				values: Object.keys(values).length ? values : undefined });
		}
	}
	if (rememberIds) for (const [id, uid] of ids) resources.documentIds.set(id, uid);
	return { version: documentVersion, root: ids.get(root.id())!, objects };
}

interface SavedNode extends DocumentTransform {
	type: "Node";
	id: NodeUid;
	parent?: NodeUid;
	order?: number;
	name?: string;
	layer?: number;
}

export type SavedObject = SavedNode
	| { type: string; node: NodeUid; properties?: Record<string, unknown>; state?: unknown }
	| { type: "Script"; node: NodeUid; script: string; values?: Record<string, unknown> };

export function deserializeDocument(value: unknown, resources = new SceneReferences()) {
	const data = record(value, t(text.document));
	expect(data.version === documentVersion, t(text.unsupportedDocumentVersion));
	const types = componentTypes();
	const nodes = new Map<NodeUid, Node>();
	const resolveReferences: (() => void)[] = [];

	function nodeUid(value: unknown) {
		expect(isNodeUid(value), t(text.invalidNodeUid, { id: String(value) }));
		return value;
	}

	function findNode(value: unknown) {
		const node = nodes.get(nodeUid(value));
		expect(node, t(text.nodeReferenceNotFound));
		return node;
	}

	const restoredExtensions = new Map([...sceneComponentExtensions()].map(([type, extension]) =>
		[type, extension.restore?.({ resources, findNode, defer: callback => resolveReferences.push(callback) })] as const));

	function restoreComponent(node: Node, value: unknown) {
		const data = record(value, t(text.component));
		const type = string(data.type);
		expect(Object.hasOwn(types, type), t(text.unknownComponent) + " " + type);
		const index = node.componentCount();
		const component = node.createComponent<Component>(types[type as keyof typeof types]);
		expect(component, t(text.invalidComponentProperties));
		if (data.properties !== undefined) {
			const properties = { ...record(data.properties, t(text.componentProperties)) };
			if (type === "LODGroup") {
				const mode = properties.fadeMode;
				expect(mode === undefined || mode === LODFadeMode.None || mode === LODFadeMode.CrossFade,
					t(text.invalidComponentProperties));
				const heights = properties.screenHeights ?? (component as LODGroup).screenHeights;
				const widths = properties.fadeWidths;
				const lower = properties.lowerMeshes;
				expect(Array.isArray(heights) && heights.length >= 1 && heights.length <= 8 &&
					heights.every((v, i) => Number.isFinite(v) && v >= 0 && v < (i ? heights[i - 1] : 1)) &&
					(widths === undefined || (Array.isArray(widths) && widths.length === heights.length &&
						widths.every(v => Number.isFinite(v) && v >= 0 && v <= 1))) &&
					(lower === undefined || (Array.isArray(lower) && lower.length < heights.length)),
					t(text.invalidComponentProperties));
			}
			const direct = JSON.parse(node.componentProperties(index)) as Record<string, unknown>;
			for (const field of reflectedFields(type, () => true)) {
				if (!Object.hasOwn(properties, field.name)) continue;
				const value = properties[field.name];
				if (type === "ParticleSystem" && field.type === "Float32Array") {
					const keys = list(value).map(v => Math.fround(number(v)));
					if (field.name.endsWith("CurveTangents")) {
						const curve = list(properties[field.name.slice(0, -8)] ?? []);
						expect(!keys.length || keys.length === (curve.length / 2 - 1) * 5, t(text.invalidComponentProperties));
						for (let i = 0; i < keys.length; i += 5) {
							integer(keys[i], 0, 2);
							expect(keys[i + 1] >= 0 && keys[i + 1] <= keys[i + 3] && keys[i + 3] <= 1,
								t(text.invalidComponentProperties));
						}
					} else {
						const stride = field.name.toLowerCase().endsWith("gradient") ? 5 : 2;
						expect(keys.length % stride === 0 && keys.length <= 64 * stride &&
							keys.every((v, i) => i % stride !== 0 || (v >= 0 && v <= 1 && (!i || v > keys[i - stride]))),
							t(text.invalidComponentProperties));
					}
				}
				if (type === "Camera" && field.name === "cullingMask") integer(value, -0x80000000, 0x7fffffff);
				if (field.resource) {
					expect(isAssetProperty(value, field.collection), t(text.invalidComponentProperties));
					resources.setAsset(node, index, field.name, value);
				} else if (field.sceneObject) {
					resolveReferences.push(() => {
						const restoreObject = (item: unknown) => {
							if (item === null) return undefined;
							const target = restoreField(item);
							expect(target && typeof target === "object" && !Array.isArray(target) && !target.script,
								t(text.invalidComponentProperties));
							const targetType = field.sceneObject!;
							if (!target.component) {
								expect(assignable(VibeRegistry.find(targetType), "Node"), t(text.invalidComponentProperties));
								return target.node;
							}
							expect(assignable(VibeRegistry.find(target.component), targetType), t(text.invalidComponentProperties));
							return referencedComponent(target);
						};
						const resolved = field.collection ? list(value).map(restoreObject) : restoreObject(value);
						expect(Reflect.set(component, field.name, resolved), t(text.invalidComponentProperties));
					});
				} else {
					if (Object.hasOwn(direct, field.name)) continue;
					const current: unknown = Reflect.get(component, field.name);
					const valid = Array.isArray(current) ? Array.isArray(value) && value.every(propertyScalar)
						: propertyScalar(current) && propertyScalar(value) && typeof value === typeof current;
					expect(valid && Reflect.set(component, field.name, value), t(text.invalidComponentProperties));
				}
				delete properties[field.name];
			}
			expect(node.setComponentProperties(index, JSON.stringify(properties)), t(text.invalidComponentProperties));
		}
		const state = data.state === undefined ? undefined : record(data.state, t(text.component));
		restoredExtensions.get(type)?.(node, index, component, state);
	}

	function vector(value: unknown): [number, number, number] | undefined {
		if (value === undefined) return;
		const [x, y, z] = list(value, 3).map(number);
		return [x, y, z];
	}

	function restoreField(value: unknown): ScriptFieldValue {
		if (isScriptValue(value)) return value;
		const data = record(value, t(text.scriptComponentPropertyReference));
		const node = findNode(data.node);
		if (data.script !== undefined) {
			const script = data.script;
			expect(isAssetReference(script) && data.component === undefined,
				t(text.scriptComponentPropertyReference));
			const occurrence = data.occurrence === undefined ? 0 : integer(data.occurrence);
			const attachment = resources.scripts(node).filter(value => sameScriptType(value, { script }))[occurrence];
			expect(attachment, t(text.scriptComponentPropertyReference));
			return { node, script: attachment, occurrence };
		}
		if (data.component === undefined) {
			expect(data.occurrence === undefined, t(text.scriptComponentPropertyReference));
			return { node };
		}
		const reference = {
			node, component: string(data.component),
			occurrence: data.occurrence === undefined ? 0 : integer(data.occurrence),
		};
		expect(referencedComponent(reference), t(text.scriptComponentPropertyReference));
		return reference;
	}

	function restoreNode(data: Record<string, unknown>) {
		const id = nodeUid(data.id);
		expect(!nodes.has(id), t(text.duplicateNodeId) + " " + id);
		const node = new Node();
		nodes.set(id, node);
		if (data.name !== undefined) node.setName(string(data.name));
		if (data.layer !== undefined) node.layer = integer(data.layer, 0, 31);
		node.setLocal(composeTransform({
			position: vector(data.position), rotation: vector(data.rotation), scale: vector(data.scale), shear: vector(data.shear),
		}));
		return { id, node, parent: data.parent === undefined ? undefined : nodeUid(data.parent),
			order: data.order === undefined ? 0 : integer(data.order) };
	}

	function restoreScript(node: Node, data: Record<string, unknown>) {
		const path = data.script;
		expect(isAssetReference(path) && data.component === undefined, t(text.invalidScriptReference));
		const values = record(data.values ?? {}, t(text.scriptComponentProperties));
		const attachment: ScriptAttachment = { script: path, values: {} };
		resources.addScript(node, attachment);
		resolveReferences.push(() => {
			attachment.values = Object.fromEntries(Object.entries(values).map(([name, field]) => [name, restoreField(field)]));
		});
	}

	const objects = list(data.objects).map(value => record(value, t(text.document)));
	const nodeRecords = objects.filter(object => object.type === "Node").map(restoreNode);
	const rootId = nodeUid(data.root);
	const root = findNode(rootId);
	const childrenByParent = new Map<NodeUid, typeof nodeRecords>();
	for (const item of nodeRecords) {
		const { id, parent } = item;
		expect((id === rootId) === (parent === undefined), t(text.invalidNodeHierarchy));
		if (!parent) continue;
		findNode(parent);
		const siblings = childrenByParent.get(parent) ?? [];
		siblings.push(item);
		childrenByParent.set(parent, siblings);
	}
	const traversal = [{ id: rootId, node: root }];
	for (const { id, node } of traversal) {
		const siblings = childrenByParent.get(id);
		if (!siblings) continue;
		siblings.sort((left, right) => left.order - right.order || compareNodeUids(left.id, right.id));
		for (const child of siblings) {
			node.addChild(child.node);
			traversal.push(child);
		}
	}
	expect(traversal.length === nodes.size, t(text.invalidNodeHierarchy));
	for (const object of objects) {
		if (object.type === "Node") continue;
		const node = findNode(object.node);
		if (object.type === "Script") restoreScript(node, object);
		else restoreComponent(node, object);
	}
	resolveReferences.forEach(resolve => resolve());
	for (const { id, node } of nodeRecords) resources.documentIds.set(node.id(), id);
	return root;
}
