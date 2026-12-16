import { sceneComponentExtensions } from "./component-extensions";
import { t } from "../i18n";
import { text } from "../text";
import { expect, integer, list, number, record, string } from "./document-values";
import { SceneReferences, sceneAssetField, type NativeAssetProperty, type SceneAssets } from "./scene-references";
import { isAssetReference } from "../assets/reference";
import { assignable, reflectedFields } from "../inspector/reflected-fields";
import { equalScriptValues, isScriptValue, type ScriptAttachment } from "../scripts/schema";
import { nativeComponentReference, referencedComponent, sameScriptType, type ScriptFieldValue } from "../scripts/references";
import { composeTransform, serializeTransform, type DocumentTransform } from "./document-transform";

export type DocumentKind = "scene" | "prefab";
export const documentSuffix = ".prefab";
export const documentVersion = 5;
export type NodeUid = `nid://${string}`;

function isNodeUid(value: unknown): value is NodeUid {
	return typeof value === "string" && /^nid:\/\/[0-9a-f]{12}$/.test(value);
}

export function isDocumentPath(path: string) {
	return path.toLowerCase().endsWith(documentSuffix);
}

export function componentTypes() {
	const types: Record<string, new () => Component> = { Camera, InstancedMeshDrawable, SkinMeshDrawable, AnimationPlayer,
		AmbientLight, DirectionalLight, PointLight, SpotLight, DebugRenderer };
	for (const [type, extension] of sceneComponentExtensions()) types[type] = extension.constructor;
	return types;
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
	kind: DocumentKind;
	root: NodeUid;
	objects: SavedObject[];
}

export function serializeDocument(kind: DocumentKind, root: Node, assets: SceneAssets, resources = new SceneReferences()): SavedDocument {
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

	function componentDefaults(type: string) {
		let properties = defaults.get(type);
		if (!properties) {
			const index = scratch.componentCount();
			const constructor = types[type as keyof typeof types];
			expect(constructor && scratch.createComponent<Component>(constructor), t(text.unknownComponent) + " " + type);
			properties = JSON.parse(scratch.componentProperties(index)) as Record<string, unknown>;
			defaults.set(type, properties);
		}
		return properties;
	}

	function renderer(node: Node, index: number) {
		const materials = [...resources.materialSlots(node, index)];
		while (materials.at(-1) === null) materials.pop();
		return {
			mesh: resources.mesh(node, index) ?? undefined,
			materials: materials.length ? materials : undefined,
		};
	}

	function saveField(value: ScriptFieldValue) {
		if (value === null || isScriptValue(value)) return value ?? undefined;
		const node = reference(value.node);
		if (!node || (value.component && !referencedComponent(value))) return undefined;
		if (value.script) {
			const siblings = resources.scripts(value.node).filter(script => sameScriptType(script, value.script!));
			const occurrence = siblings.indexOf(value.script);
			return occurrence < 0 ? undefined : {
				node, script: value.script.script, scriptComponent: value.script.component, occurrence: occurrence || undefined,
			};
		}
		return { node, component: value.component, occurrence: value.occurrence || undefined };
	}

	function serializeComponent(node: Node, index: number) {
		const type = node.componentType(index);
		const component = node.component(index);
		expect(component, t(text.invalidComponentProperties));
		const properties = JSON.parse(node.componentProperties(index)) as Record<string, unknown>;
		const standard = componentDefaults(type);
		for (const key of Object.keys(properties))
			if (JSON.stringify(properties[key]) === JSON.stringify(standard[key])) delete properties[key];
		const values = component as unknown as Record<string, unknown>;
		for (const field of reflectedFields(type, () => true)) {
			if (sceneAssetField(field) === "native") {
				const saved = resources.nativeAssetProperty(node, index, field.name);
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
				if (saved !== undefined) properties[field.name] = saved;
			}
		}
		let state: unknown;
		switch (type) {
		case "InstancedMeshDrawable":
			state = renderer(node, index);
			break;
		case "SkinMeshDrawable": {
			const skin = component as SkinMeshDrawable;
			const joints = Array.from({ length: skin.jointCount() }, (_, i) => reference(skin.joint(i)));
			while (joints.at(-1) === null) joints.pop();
			state = { ...renderer(node, index), skeleton: resources.componentAsset(node, "skeleton", index),
				joints: joints.length ? joints : undefined };
			break;
		}
		case "AnimationPlayer": {
			const player = component as AnimationPlayer;
			const targets = Array.from({ length: player.targetCount() }, (_, i) =>
				({ node: reference(player.targetNode(i)), bone: player.targetBone(i) })).filter(target => target.node !== null);
			const clip = resources.animationClip(node, index) ?? assets.sourceReference(player.clipPath());
			expect(clip || !player.clipPath(), t(text.unindexedAnimation) + " " + player.clipPath());
			const standard = new AnimationPlayer();
			state = {
				clip,
				step: player.frameStep() !== standard.frameStep() ? player.frameStep() : undefined,
				hold: player.frameHold() !== standard.frameHold() ? player.frameHold() : undefined,
				targets: targets.length ? targets : undefined,
			};
			break;
		}
		default:
			state = sceneComponentExtensions().get(type)?.save?.(node, index, component, { assets, resources, reference });
		}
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
			...serializeTransform(node.local()),
		});
		for (let index = 0; index < node.componentCount(); index++)
			objects.push({ node: id, ...serializeComponent(node, index) });
		for (const attachment of resources.scripts(node)) {
			const definition = assets.scriptDefinition?.(attachment.script, attachment.component);
			const values = Object.fromEntries(Object.entries(attachment.values).flatMap(([name, value]) => {
				const field = definition?.properties.find(property => property.name === name);
				const saved = equalScriptValues(value, field?.default) ? undefined : saveField(value);
				return saved === undefined ? [] : [[name, saved]];
			}));
			objects.push({ type: "Script", node: id, script: attachment.script, component: attachment.component,
				values: Object.keys(values).length ? values : undefined });
		}
	}
	for (const [id, uid] of ids) resources.documentIds.set(id, uid);
	return { version: documentVersion, kind, root: ids.get(root.id())!, objects };
}

interface SavedNode extends DocumentTransform {
	type: "Node";
	id: NodeUid;
	parent?: NodeUid;
	order?: number;
	name?: string;
}

export type SavedObject = SavedNode
	| { type: string; node: NodeUid; properties?: Record<string, unknown>; state?: unknown }
	| { type: "Script"; node: NodeUid; script: string; component: string; values?: Record<string, unknown> };

export function deserializeDocument(value: unknown, kind: DocumentKind, resources = new SceneReferences()) {
	const data = record(value, t(text.document));
	expect(data.version === documentVersion, t(text.unsupportedDocumentVersion));
	expect(data.kind === kind, t(text.documentTypeDoesNotMatch));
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

	function materialReference(value: unknown) {
		expect(isAssetReference(value), t(text.invalidMaterialReference));
		return value;
	}

	function restoreRenderer(node: Node, index: number, state: Record<string, unknown>) {
		const mesh = state.mesh ?? null;
		expect(mesh === null || isAssetReference(mesh), t(text.invalidMeshReference));
		resources.setMesh(node, index, mesh);
		const slots = list(state.materials ?? []).map(value => value === null ? null : materialReference(value));
		resources.setMaterialSlots(node, index, slots);
	}

	function restoreComponent(node: Node, value: unknown) {
		const data = record(value, t(text.component));
		const type = string(data.type);
		expect(Object.hasOwn(types, type), t(text.unknownComponent) + " " + type);
		const index = node.componentCount();
		const component = node.createComponent<Component>(types[type as keyof typeof types]);
		expect(component, t(text.invalidComponentProperties));
		if (data.properties !== undefined) {
			const properties = { ...record(data.properties, t(text.componentProperties)) };
			for (const field of reflectedFields(type, () => true)) {
				if (!Object.hasOwn(properties, field.name)) continue;
				const value = properties[field.name];
				const nativeAsset = sceneAssetField(field) === "native";
				if (nativeAsset) {
					const valid = (item: unknown) => item === null || isAssetReference(item);
					expect(field.collection ? Array.isArray(value) && value.every(valid) : valid(value), t(text.invalidComponentProperties));
					resources.setNativeAssetProperty(node, index, field.name, value as NativeAssetProperty);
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
				} else continue;
				delete properties[field.name];
			}
			expect(node.setComponentProperties(index, JSON.stringify(properties)), t(text.invalidComponentProperties));
		}
		const state = record(data.state ?? {}, t(text.component));
		switch (type) {
		case "InstancedMeshDrawable": {
			restoreRenderer(node, index, state);
			break;
		}
		case "SkinMeshDrawable": {
			const skin = component as SkinMeshDrawable;
			restoreRenderer(node, index, state);
			if (state.skeleton !== undefined) {
				expect(isAssetReference(state.skeleton), t(text.invalidSkeletonReference));
				resources.setComponentAsset(node, "skeleton", index, state.skeleton);
			}
			resolveReferences.push(() => list(state.joints ?? []).forEach((ref, i) => skin.setJoint(i, ref === null ? undefined : findNode(ref))));
			break;
		}
		case "AnimationPlayer": {
			const player = component as AnimationPlayer;
			const clip = state.clip;
			if (isAssetReference(clip)) resources.setAnimationClip(node, index, clip);
			else expect(clip === undefined, t(text.invalidAnimationReference));
			if (state.step !== undefined) player.setFrameStep(integer(state.step, 1, 0xffffffff));
			if (state.hold !== undefined) player.setHold(integer(state.hold, 1, 0x7fffffff));
			resolveReferences.push(() => {
				for (const value of list(state.targets ?? [])) {
					const target = record(value, t(text.animationTarget));
					player.addTarget(findNode(target.node), integer(target.bone, 0, 0xffffffff));
				}
			});
			break;
		}
		default:
			restoredExtensions.get(type)?.(node, index, component, data.state === undefined ? undefined : state);
		}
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
			const script = data.script, component = data.scriptComponent;
			expect(isAssetReference(script) && typeof component === "string" && component.trim() && data.component === undefined,
				t(text.scriptComponentPropertyReference));
			const occurrence = data.occurrence === undefined ? 0 : integer(data.occurrence);
			const attachment = resources.scripts(node).filter(value => sameScriptType(value, { script, component }))[occurrence];
			expect(attachment, t(text.scriptComponentPropertyReference));
			return { node, script: attachment, occurrence };
		}
		expect(data.scriptComponent === undefined, t(text.scriptComponentPropertyReference));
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
		node.setLocal(composeTransform({
			position: vector(data.position), rotation: vector(data.rotation), scale: vector(data.scale), shear: vector(data.shear),
		}));
		return { id, node, parent: data.parent === undefined ? undefined : nodeUid(data.parent),
			order: data.order === undefined ? 0 : integer(data.order) };
	}

	function restoreScript(node: Node, data: Record<string, unknown>) {
		const path = data.script, component = data.component;
		expect(isAssetReference(path), t(text.invalidScriptReference));
		expect(typeof component === "string" && Boolean(component.trim()), t(text.invalidScriptComponentId));
		const values = record(data.values ?? {}, t(text.scriptComponentProperties));
		const attachment: ScriptAttachment = { script: path, component, values: {} };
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
