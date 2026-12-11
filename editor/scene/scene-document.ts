import { t } from "../i18n";
import { isRecord } from "../assets/files";
import { SceneReferences, type SceneAssets } from "./scene-references";
import { isAssetReference } from "../assets/reference";
import { isScriptValue, type ScriptAttachment } from "../scripts/schema";

export type DocumentKind = "scene" | "prefab";
export const documentSuffix = ".prefab";
export const documentVersion = 3;

export function isDocumentPath(path: string) {
	return path.toLowerCase().endsWith(documentSuffix);
}

const matrixFields = [
	"_11", "_12", "_13", "_14", "_21", "_22", "_23", "_24",
	"_31", "_32", "_33", "_34", "_41", "_42", "_43", "_44",
] as const;
const colorValues = (color: Color) => [color.r, color.g, color.b, color.a];

export function componentTypes() {
	return { Camera, AudioSource, InstancedMeshDrawable, SkinMeshDrawable, AnimationPlayer, AmbientLight,
		DirectionalLight, PointLight, SpotLight, Terrain, DebugRenderer } satisfies Record<string, new () => Component>;
}

function children(node: Node) {
	return Array.from({ length: node.childCount() }, (_, i) => node.child(i))
		.filter((child): child is Node => Boolean(child?.editorVisible()));
}

export function serializeDocument(kind: DocumentKind, root: Node, assets: SceneAssets, resources = new SceneReferences()) {
	const ids = new Map<number, number>();
	function collect(node: Node) {
		ids.set(node.id(), ids.size);
		children(node).forEach(collect);
	}
	collect(root);
	const reference = (node: Node | undefined) => node ? ids.get(node.id()) ?? null : null;
	const renderer = (node: Node, index: number) => ({
		mesh: resources.mesh(node, index) ?? null,
		materials: resources.materialSlots(node, index),
	});

	function serializeComponent(node: Node, index: number) {
		const type = node.componentType(index);
		const component = node.component(index);
		const properties: unknown = JSON.parse(node.componentProperties(index));
		let state: unknown;
		switch (type) {
		case "AudioSource":
			state = { clip: resources.audioClip(node, index) ?? null };
			break;
		case "InstancedMeshDrawable":
			state = renderer(node, index);
			break;
		case "SkinMeshDrawable": {
			const skin = component as SkinMeshDrawable;
			state = { ...renderer(node, index), joints: Array.from({ length: skin.jointCount() }, (_, i) => reference(skin.joint(i))) };
			break;
		}
		case "AnimationPlayer": {
			const player = component as AnimationPlayer;
			const targets = Array.from({ length: player.targetCount() }, (_, i) =>
				({ node: reference(player.targetNode(i)), bone: player.targetBone(i) })).filter(target => target.node !== null);
			const clip = resources.animationClip(node, index) ?? assets.sourceReference(player.clipPath());
			expect(clip || !player.clipPath(), t("unindexedAnimation") + " " + player.clipPath());
			state = { clip: clip ?? "", step: player.frameStep(), hold: player.frameHold(), targets };
			break;
		}
		case "Terrain": {
			const tile = component as Terrain;
			const grass = tile.grass();
			if (!tile.patchSize()) break;
			state = {
				cells: [tile.cellsX(), tile.cellsZ()], spacing: tile.spacing(), patch: tile.patchSize(),
				lod: [tile.lodLevels(), tile.lodDistance()],
				heights: tile.heights(), weights: tile.weights(), densities: tile.grassDensities(),
				layers: Array.from({ length: 4 }, (_, i) => {
					const layer = tile.layer(i);
					if (!layer) return null;
					const path = layer.texture();
					const reference = resources.terrainTexture(node, i) ?? (path ? assets.textureReference(path) : undefined);
					expect(reference || !path, t("unindexedTerrainTexture") + " " + path);
					return { tint: colorValues(layer.tint()), texture: reference ?? "", repeat: layer.repeat() };
				}),
				grass: grass ? { tint: colorValues(grass.tint()), parameters: grass.parameters() } : null,
				neighbors: Array.from({ length: tile.neighborCount() }, (_, i) => reference(tile.neighborNode(i)))
					.filter(id => id !== null),
			};
			break;
		}
		}
		return { type, properties, state };
	}

	function serializeNode(node: Node): SavedNode {
		const local = node.local();
		const scripts = resources.scripts(node);
		return {
			id: ids.get(node.id())!, name: node.name(), local: matrixFields.map(field => local[field]),
			components: Array.from({ length: node.componentCount() }, (_, i) => serializeComponent(node, i)),
			scripts: scripts.length ? scripts : undefined,
			children: children(node).map(serializeNode),
		};
	}
	return { version: documentVersion, kind, root: serializeNode(root) };
}

interface SavedNode {
	id: number;
	name: string;
	local: number[];
	components: { type: string; properties: unknown; state: unknown }[];
	scripts?: readonly ScriptAttachment[];
	children: SavedNode[];
}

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
	const nodes = new Map<number, Node>();
	const terrains = new Map<number, Terrain>();
	const resolveReferences: (() => void)[] = [];
	const layers = new Map<string, TerrainLayer>();
	const grasses = new Map<string, TerrainGrass>();

	function findNode(value: unknown) {
		const node = nodes.get(integer(value));
		expect(node, t("nodeReferenceNotFound"));
		return node;
	}

	function restoreTerrain(id: number, node: Node, tile: Terrain, value: unknown) {
		const state = record(value, t("terrainData"));
		const [x, z] = list(state.cells, 2).map(n => integer(n, 1, 1024));
		const [levels, distance] = list(state.lod, 2);
		expect(tile.configure(x, z, number(state.spacing), integer(state.patch, 4, 64)) &&
			tile.setLod(integer(levels, 1, 7), number(distance)), t("invalidTerrainConfiguration"));
		const samples = (x + 1) * (z + 1);
		expect(tile.setHeights(list(state.heights, samples).map(number)) &&
			tile.setWeights(list(state.weights, 4 * samples).map(number)), t("invalidTerrainSamples"));
		list(state.layers, 4).forEach((value, index) => {
			if (value === null) return;
			const data = record(value, t("terrainLayer"));
			const textureRef = data.texture;
			expect(textureRef === "" || isAssetReference(textureRef), t("invalidTerrainTextureReference"));
			if (textureRef) resources.setTerrainTexture(node, index, textureRef);
			const key = JSON.stringify(data);
			let layer = layers.get(key);
			if (!layer) {
				layer = new TerrainLayer();
				expect(layer.configure(color(data.tint), "", number(data.repeat)), t("invalidTerrainLayerConfiguration"));
				layers.set(key, layer);
			}
			expect(tile.setLayer(index, layer), t("couldNotSetTerrainLayer"));
		});
		if (state.grass !== null) {
			const data = record(state.grass, t("grassConfiguration"));
			const key = JSON.stringify(data);
			let grass = grasses.get(key);
			if (!grass) {
				grass = new TerrainGrass();
				const [density, min, max, distance, seed, layer] = list(data.parameters, 6);
				expect(grass.configure(color(data.tint), number(density), number(min), number(max), number(distance),
					integer(seed, -2147483648, 2147483647), integer(layer, -1, 3)), t("invalidGrassConfiguration"));
				grasses.set(key, grass);
			}
			expect(tile.setGrass(grass), t("couldNotSetGrass"));
		}
		const densities = list(state.densities);
		expect((densities.length === samples || densities.length === 0) &&
			tile.setGrassDensities(densities.map(number)), t("invalidGrassSamples"));
		resolveReferences.push(() => {
			for (const ref of list(state.neighbors).map(n => integer(n))) {
				const neighbor = terrains.get(ref);
				expect(ref !== id && neighbor && tile.connect(neighbor), t("invalidTerrainConnection"));
			}
		});
	}

	function materialReference(value: unknown) {
		expect(isAssetReference(value), t("invalidMaterialReference"));
		return value;
	}

	function restoreRenderer(node: Node, index: number, state: Record<string, unknown>) {
		const mesh = state.mesh;
		expect(mesh === null || isAssetReference(mesh), t("invalidMeshReference"));
		resources.setMesh(node, index, mesh);
		const slots = list(state.materials).map(value => value === null ? null : materialReference(value));
		resources.setMaterialSlots(node, index, slots);
	}

	function restoreComponent(id: number, node: Node, value: unknown) {
		const data = record(value, t("component"));
		const type = string(data.type);
		expect(Object.hasOwn(types, type), t("unknownComponent") + " " + type);
		const index = node.componentCount();
		const component = node.createComponent<Component>(types[type as keyof typeof types]);
		expect(component && node.setComponentProperties(index, JSON.stringify(record(data.properties, t("componentProperties")))), t("invalidComponentProperties"));
		switch (type) {
		case "AudioSource": {
			const clip = record(data.state, t("audioSourceData")).clip;
			expect(clip === null || isAssetReference(clip), t("invalidAudioReference"));
			resources.setAudioClip(node, index, clip);
			break;
		}
		case "InstancedMeshDrawable": {
			restoreRenderer(node, index, record(data.state, t("meshData")));
			break;
		}
		case "SkinMeshDrawable": {
			const skin = component as SkinMeshDrawable;
			const state = record(data.state, t("skinnedMeshData"));
			restoreRenderer(node, index, state);
			resolveReferences.push(() => list(state.joints).forEach((ref, i) => skin.setJoint(i, ref === null ? undefined : findNode(ref))));
			break;
		}
		case "AnimationPlayer": {
			const player = component as AnimationPlayer;
			const state = record(data.state, t("animationData"));
			const clip = state.clip;
			if (isAssetReference(clip)) resources.setAnimationClip(node, index, clip);
			else expect(clip === "", t("invalidAnimationReference"));
			player.setFrameStep(integer(state.step, 1, 0xffffffff));
			player.setHold(integer(state.hold, 1, 0x7fffffff));
			resolveReferences.push(() => {
				for (const value of list(state.targets)) {
					const target = record(value, t("animationTarget"));
					player.addTarget(findNode(target.node), integer(target.bone, 0, 0xffffffff));
				}
			});
			break;
		}
		case "Terrain": {
			expect(!terrains.has(id), t("oneTerrainPerNode"));
			const tile = component as Terrain;
			terrains.set(id, tile);
			if (data.state !== undefined) restoreTerrain(id, node, tile, data.state);
			break;
		}
		}
	}

	function restoreNode(value: unknown): Node {
		const data = record(value, t("node"));
		const id = integer(data.id);
		expect(!nodes.has(id), t("duplicateNodeId"));
		const node = new Node();
		nodes.set(id, node);
		node.setName(string(data.name));
		const matrix = Matrix.identity();
		list(data.local, matrixFields.length).forEach((v, i) => { matrix[matrixFields[i]] = number(v); });
		node.setLocal(matrix);
		for (const component of list(data.components)) restoreComponent(id, node, component);
		for (const value of list(data.scripts ?? [])) {
			const script = record(value, t("scriptComponent"));
			expect(isAssetReference(script.script), t("invalidScriptReference"));
			expect(typeof script.component === "string" && Boolean(script.component.trim()), t("invalidScriptComponentId"));
			const values = Object.entries(record(script.values, t("scriptComponentProperties"))).map(([name, field]) => {
				expect(isScriptValue(field), t("invalidScriptComponentPropertyValue"));
				return [name, field] as const;
			});
			resources.addScript(node, { script: script.script, component: script.component, values: Object.fromEntries(values) });
		}
		for (const child of list(data.children)) node.addChild(restoreNode(child));
		return node;
	}

	const root = restoreNode(data.root);
	resolveReferences.forEach(resolve => resolve());
	return root;
}
