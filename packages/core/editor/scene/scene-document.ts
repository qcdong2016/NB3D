import { t } from "../i18n";
import { isRecord } from "../assets/files";
import { SceneReferences, type SceneAssets } from "./scene-references";
import { isAssetReference } from "../assets/reference";
import { equalScriptValues, isScriptValue, type ScriptAttachment } from "../scripts/schema";
import { referencedComponent, sameScriptType, type ScriptFieldValue } from "../scripts/references";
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

const colorValues = (color: Color) => [color.r, color.g, color.b, color.a];
const differentColor = (value: Color, baseline: Color) =>
	colorValues(value).some((channel, index) => channel !== colorValues(baseline)[index]) ? colorValues(value) : undefined;

export function componentTypes() {
	return { Camera, AudioSource, InstancedMeshDrawable, SkinMeshDrawable, AnimationPlayer, AmbientLight,
		DirectionalLight, PointLight, SpotLight, Terrain, DebugRenderer } satisfies Record<string, new () => Component>;
}

function compareNodeUids(left: NodeUid, right: NodeUid) {
	return left < right ? -1 : left > right ? 1 : 0;
}

function children(node: Node) {
	return Array.from({ length: node.childCount() }, (_, i) => node.child(i))
		.filter((child): child is Node => Boolean(child?.editorVisible()));
}

export function serializeDocument(kind: DocumentKind, root: Node, assets: SceneAssets, resources = new SceneReferences()) {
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
			expect(constructor && scratch.createComponent<Component>(constructor), t("unknownComponent") + " " + type);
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
		const properties = JSON.parse(node.componentProperties(index)) as Record<string, unknown>;
		const standard = componentDefaults(type);
		for (const key of Object.keys(properties))
			if (JSON.stringify(properties[key]) === JSON.stringify(standard[key])) delete properties[key];
		let state: unknown;
		switch (type) {
		case "AudioSource":
			state = { clip: resources.audioClip(node, index) };
			break;
		case "InstancedMeshDrawable":
			state = renderer(node, index);
			break;
		case "SkinMeshDrawable": {
			const skin = component as SkinMeshDrawable;
			const joints = Array.from({ length: skin.jointCount() }, (_, i) => reference(skin.joint(i)));
			while (joints.at(-1) === null) joints.pop();
			state = { ...renderer(node, index), joints: joints.length ? joints : undefined };
			break;
		}
		case "AnimationPlayer": {
			const player = component as AnimationPlayer;
			const targets = Array.from({ length: player.targetCount() }, (_, i) =>
				({ node: reference(player.targetNode(i)), bone: player.targetBone(i) })).filter(target => target.node !== null);
			const clip = resources.animationClip(node, index) ?? assets.sourceReference(player.clipPath());
			expect(clip || !player.clipPath(), t("unindexedAnimation") + " " + player.clipPath());
			const standard = new AnimationPlayer();
			state = {
				clip,
				step: player.frameStep() !== standard.frameStep() ? player.frameStep() : undefined,
				hold: player.frameHold() !== standard.frameHold() ? player.frameHold() : undefined,
				targets: targets.length ? targets : undefined,
			};
			break;
		}
		case "Terrain": {
			const tile = component as Terrain;
			const grass = tile.grass();
			if (!tile.patchSize()) break;
			const heights = tile.heights(), weights = tile.weights(), densities = tile.grassDensities();
			const neighbors = Array.from({ length: tile.neighborCount() }, (_, i) => reference(tile.neighborNode(i)))
				.filter(id => id !== null);
			const defaultLayer = new TerrainLayer();
			const defaultGrass = new TerrainGrass();
			const grassParameters = grass?.parameters();
			const layerNames = ["density", "minHeight", "maxHeight", "drawDistance", "seed", "layer"];
			const layerDefaults = defaultGrass.parameters();
			const lod = tile.lodLevels() !== Math.log2(tile.patchSize()) + 1 ||
				tile.lodDistance() !== Math.fround(tile.spacing() * tile.patchSize() * 2);
			const layers = Array.from({ length: 4 }, (_, i) => {
				const layer = tile.layer(i);
				if (!layer) return null;
				const path = layer.texture();
				const texture = resources.terrainTexture(node, i) ?? (path ? assets.textureReference(path) : undefined);
				expect(texture || !path, t("unindexedTerrainTexture") + " " + path);
				return {
					tint: differentColor(layer.tint(), defaultLayer.tint()),
					texture,
					repeat: layer.repeat() !== defaultLayer.repeat() ? layer.repeat() : undefined,
				};
			});
			while (layers.at(-1) === null) layers.pop();
			state = {
				cells: [tile.cellsX(), tile.cellsZ()],
				spacing: tile.spacing() !== 1 ? tile.spacing() : undefined,
				patchSize: tile.patchSize() !== 32 ? tile.patchSize() : undefined,
				lod: lod ? { levels: tile.lodLevels(), distance: tile.lodDistance() } : undefined,
				heights: heights.some(Boolean) ? heights : undefined,
				weights: weights.some((weight, index) => weight !== (index % 4 ? 0 : 1)) ? weights : undefined,
				grassDensities: densities.some(Boolean) ? densities : undefined,
				layers: layers.length ? layers : undefined,
				grass: grass && grassParameters ? {
					tint: differentColor(grass.tint(), defaultGrass.tint()),
					...Object.fromEntries(layerNames.flatMap((name, i) =>
						grassParameters[i] === layerDefaults[i] ? [] : [[name, grassParameters[i]]])),
				} : undefined,
				neighbors: neighbors.length ? neighbors : undefined,
			};
			break;
		}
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

type SavedObject = SavedNode
	| { type: string; node: NodeUid; properties?: Record<string, unknown>; state?: unknown }
	| { type: "Script"; node: NodeUid; script: string; component: string; values?: Record<string, unknown> };

function expect(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

function record(value: unknown, label: string) {
	expect(isRecord(value), t("invalidRecord", { label }));
	return value;
}

function list(value: unknown, length?: number): unknown[] {
	expect(Array.isArray(value) && (length === undefined || value.length === length), t("invalidArrayOrArrayLength"));
	return value;
}

function number(value: unknown) {
	expect(typeof value === "number" && Number.isFinite(value), t("invalidNumber"));
	return value;
}

function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) {
	const n = number(value);
	expect(Number.isSafeInteger(n) && n >= min && n <= max, t("integerOutOfRange"));
	return n;
}

function string(value: unknown) {
	expect(typeof value === "string", t("invalidTextValue"));
	return value;
}

function color(value: unknown) {
	const [r, g, b, a] = list(value, 4).map(number);
	return new Color(r, g, b, a);
}

export function deserializeDocument(value: unknown, kind: DocumentKind, resources = new SceneReferences()) {
	const data = record(value, t("document"));
	expect(data.version === documentVersion, t("unsupportedDocumentVersion"));
	expect(data.kind === kind, t("documentTypeDoesNotMatch"));
	const types = componentTypes();
	const nodes = new Map<NodeUid, Node>();
	const terrains = new Map<number, Terrain>();
	const resolveReferences: (() => void)[] = [];
	const layers = new Map<string, TerrainLayer>();
	const grasses = new Map<string, TerrainGrass>();

	function nodeUid(value: unknown) {
		expect(isNodeUid(value), t("invalidNodeUid", { id: String(value) }));
		return value;
	}

	function findNode(value: unknown) {
		const node = nodes.get(nodeUid(value));
		expect(node, t("nodeReferenceNotFound"));
		return node;
	}

	function restoreTerrain(node: Node, tile: Terrain, value: unknown) {
		const state = record(value, t("terrainData"));
		const [x, z] = list(state.cells, 2).map(value => integer(value, 1, 1024));
		expect(tile.configure(x, z, number(state.spacing ?? 1), integer(state.patchSize ?? 32, 4, 64)), t("invalidTerrainConfiguration"));
		if (state.lod !== undefined) {
			const lod = record(state.lod, t("terrainData"));
			expect(tile.setLod(integer(lod.levels ?? tile.lodLevels(), 1, 7), number(lod.distance ?? tile.lodDistance())),
				t("invalidTerrainConfiguration"));
		}
		const samples = (x + 1) * (z + 1);
		if (state.heights !== undefined)
			expect(tile.setHeights(list(state.heights, samples).map(number)), t("invalidTerrainSamples"));
		if (state.weights !== undefined)
			expect(tile.setWeights(list(state.weights, 4 * samples).map(number)), t("invalidTerrainSamples"));
		const savedLayers = list(state.layers ?? []);
		expect(savedLayers.length <= 4, t("invalidTerrainLayerConfiguration"));
		savedLayers.forEach((value, index) => {
			if (value === null) return;
			const data = record(value, t("terrainLayer"));
			const texture = data.texture;
			if (texture !== undefined) {
				expect(isAssetReference(texture), t("invalidTerrainTextureReference"));
				resources.setTerrainTexture(node, index, texture);
			}
			const key = JSON.stringify(data);
			let layer = layers.get(key);
			if (!layer) {
				layer = new TerrainLayer();
				expect(layer.configure(data.tint === undefined ? layer.tint() : color(data.tint), "",
					number(data.repeat ?? layer.repeat())), t("invalidTerrainLayerConfiguration"));
				layers.set(key, layer);
			}
			expect(tile.setLayer(index, layer), t("couldNotSetTerrainLayer"));
		});
		if (state.grass !== undefined) {
			const data = record(state.grass, t("grassConfiguration"));
			const key = JSON.stringify(data);
			let grass = grasses.get(key);
			if (!grass) {
				grass = new TerrainGrass();
				const [density, min, max, distance, seed, layer] = grass.parameters();
				expect(grass.configure(data.tint === undefined ? grass.tint() : color(data.tint),
					number(data.density ?? density), number(data.minHeight ?? min), number(data.maxHeight ?? max),
					number(data.drawDistance ?? distance), integer(data.seed ?? seed, -2147483648, 2147483647),
					integer(data.layer ?? layer, -1, 3)), t("invalidGrassConfiguration"));
				grasses.set(key, grass);
			}
			expect(tile.setGrass(grass), t("couldNotSetGrass"));
		}
		if (state.grassDensities !== undefined)
			expect(tile.setGrassDensities(list(state.grassDensities, samples).map(number)), t("invalidGrassSamples"));
		resolveReferences.push(() => {
			for (const reference of list(state.neighbors ?? [])) {
				const neighbor = terrains.get(findNode(reference).id());
				expect(neighbor && neighbor !== tile && tile.connect(neighbor), t("invalidTerrainConnection"));
			}
		});
	}

	function materialReference(value: unknown) {
		expect(isAssetReference(value), t("invalidMaterialReference"));
		return value;
	}

	function restoreRenderer(node: Node, index: number, state: Record<string, unknown>) {
		const mesh = state.mesh ?? null;
		expect(mesh === null || isAssetReference(mesh), t("invalidMeshReference"));
		resources.setMesh(node, index, mesh);
		const slots = list(state.materials ?? []).map(value => value === null ? null : materialReference(value));
		resources.setMaterialSlots(node, index, slots);
	}

	function restoreComponent(node: Node, value: unknown) {
		const data = record(value, t("component"));
		const type = string(data.type);
		expect(Object.hasOwn(types, type), t("unknownComponent") + " " + type);
		const index = node.componentCount();
		const component = node.createComponent<Component>(types[type as keyof typeof types]);
		expect(component, t("invalidComponentProperties"));
		if (data.properties !== undefined)
			expect(node.setComponentProperties(index, JSON.stringify(record(data.properties, t("componentProperties")))), t("invalidComponentProperties"));
		const state = record(data.state ?? {}, t("component"));
		switch (type) {
		case "AudioSource": {
			const clip = state.clip ?? null;
			expect(clip === null || isAssetReference(clip), t("invalidAudioReference"));
			resources.setAudioClip(node, index, clip);
			break;
		}
		case "InstancedMeshDrawable": {
			restoreRenderer(node, index, state);
			break;
		}
		case "SkinMeshDrawable": {
			const skin = component as SkinMeshDrawable;
			restoreRenderer(node, index, state);
			resolveReferences.push(() => list(state.joints ?? []).forEach((ref, i) => skin.setJoint(i, ref === null ? undefined : findNode(ref))));
			break;
		}
		case "AnimationPlayer": {
			const player = component as AnimationPlayer;
			const clip = state.clip;
			if (isAssetReference(clip)) resources.setAnimationClip(node, index, clip);
			else expect(clip === undefined, t("invalidAnimationReference"));
			if (state.step !== undefined) player.setFrameStep(integer(state.step, 1, 0xffffffff));
			if (state.hold !== undefined) player.setHold(integer(state.hold, 1, 0x7fffffff));
			resolveReferences.push(() => {
				for (const value of list(state.targets ?? [])) {
					const target = record(value, t("animationTarget"));
					player.addTarget(findNode(target.node), integer(target.bone, 0, 0xffffffff));
				}
			});
			break;
		}
		case "Terrain": {
			expect(!terrains.has(node.id()), t("oneTerrainPerNode"));
			const tile = component as Terrain;
			terrains.set(node.id(), tile);
			if (data.state !== undefined) restoreTerrain(node, tile, state);
			break;
		}
		}
	}

	function vector(value: unknown): [number, number, number] | undefined {
		if (value === undefined) return;
		const [x, y, z] = list(value, 3).map(number);
		return [x, y, z];
	}

	function restoreField(value: unknown): ScriptFieldValue {
		if (isScriptValue(value)) return value;
		const data = record(value, t("scriptComponentPropertyReference"));
		const node = findNode(data.node);
		if (data.script !== undefined) {
			const script = data.script, component = data.scriptComponent;
			expect(isAssetReference(script) && typeof component === "string" && component.trim() && data.component === undefined,
				t("scriptComponentPropertyReference"));
			const occurrence = data.occurrence === undefined ? 0 : integer(data.occurrence);
			const attachment = resources.scripts(node).filter(value => sameScriptType(value, { script, component }))[occurrence];
			expect(attachment, t("scriptComponentPropertyReference"));
			return { node, script: attachment, occurrence };
		}
		expect(data.scriptComponent === undefined, t("scriptComponentPropertyReference"));
		if (data.component === undefined) {
			expect(data.occurrence === undefined, t("scriptComponentPropertyReference"));
			return { node };
		}
		const reference = {
			node, component: string(data.component),
			occurrence: data.occurrence === undefined ? 0 : integer(data.occurrence),
		};
		expect(referencedComponent(reference), t("scriptComponentPropertyReference"));
		return reference;
	}

	function restoreNode(data: Record<string, unknown>) {
		const id = nodeUid(data.id);
		expect(!nodes.has(id), t("duplicateNodeId") + " " + id);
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
		expect(isAssetReference(path), t("invalidScriptReference"));
		expect(typeof component === "string" && Boolean(component.trim()), t("invalidScriptComponentId"));
		const values = record(data.values ?? {}, t("scriptComponentProperties"));
		const attachment: ScriptAttachment = { script: path, component, values: {} };
		resources.addScript(node, attachment);
		resolveReferences.push(() => {
			attachment.values = Object.fromEntries(Object.entries(values).map(([name, field]) => [name, restoreField(field)]));
		});
	}

	const objects = list(data.objects).map(value => record(value, t("document")));
	const nodeRecords = objects.filter(object => object.type === "Node").map(restoreNode);
	const rootId = nodeUid(data.root);
	const root = findNode(rootId);
	const childrenByParent = new Map<NodeUid, typeof nodeRecords>();
	for (const item of nodeRecords) {
		const { id, parent } = item;
		expect((id === rootId) === (parent === undefined), t("invalidNodeHierarchy"));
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
	expect(traversal.length === nodes.size, t("invalidNodeHierarchy"));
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
