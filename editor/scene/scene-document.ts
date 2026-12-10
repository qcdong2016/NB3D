import { isRecord } from "../assets/files";
import { SceneReferences, currentMesh, meshDrawable, twoSidedMaterial, type SceneAssets } from "./scene-references";
import { isGuid } from "../assets/meta";
import { isScriptValue, type ScriptAttachment } from "../scripts/schema";

export type DocumentKind = "scene" | "prefab";
export const documentSuffix = ".prefab";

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
	const mesh = (node: Node, index: number) => {
		const value = resources.mesh(node, index);
		if (!value || isGuid(value)) return value ?? null;
		const loaded = currentMesh(meshDrawable(node, index));
		return loaded ? assets.meshReference(loaded) : value;
	};

	const renderer = (node: Node, index: number) => ({
		mesh: mesh(node, index),
		materials: resources.materialSlots(node, index),
		materialFallback: resources.materialFallback(node, index),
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
			state = { clip: player.clipPath(), step: player.frameStep(), hold: player.frameHold(), targets };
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
					const textureGuid = resources.terrainTexture(node, i) ?? (path ? assets.textureReference(path) : undefined);
					return { tint: colorValues(layer.tint()), texture: textureGuid ? "" : path, textureGuid, repeat: layer.repeat() };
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
	return { version: 2, kind, root: serializeNode(root) };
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
	expect(isRecord(value), "无效的" + label);
	return value;
}

function list(value: unknown, length?: number): unknown[] {
	expect(Array.isArray(value) && (length === undefined || value.length === length), "数组格式或长度无效");
	return value;
}

function number(value: unknown) {
	expect(typeof value === "number" && Number.isFinite(value), "数值无效");
	return value;
}

function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) {
	const n = number(value);
	expect(Number.isSafeInteger(n) && n >= min && n <= max, "整数超出范围");
	return n;
}

function string(value: unknown) {
	expect(typeof value === "string", "文本值无效");
	return value;
}

function color(value: unknown) {
	const [r, g, b, a] = list(value, 4).map(number);
	return new Color(r, g, b, a);
}

export function deserializeDocument(value: unknown, kind: DocumentKind, resources = new SceneReferences()) {
	const data = record(value, "文档");
	expect(data.version === 1 || data.version === 2, "不支持的文档版本");
	const legacy = data.version === 1;
	expect(data.kind === kind, "文档类型不匹配");
	const types = componentTypes();
	const nodes = new Map<number, Node>();
	const terrains = new Map<number, Terrain>();
	const resolveReferences: (() => void)[] = [];
	const layers = new Map<string, TerrainLayer>();
	const grasses = new Map<string, TerrainGrass>();

	function findNode(value: unknown) {
		const node = nodes.get(integer(value));
		expect(node, "节点引用不存在");
		return node;
	}

	function restoreTerrain(id: number, node: Node, tile: Terrain, value: unknown) {
		const state = record(value, "地形数据");
		const [x, z] = list(state.cells, 2).map(n => integer(n, 1, 1024));
		const [levels, distance] = list(state.lod, 2);
		expect(tile.configure(x, z, number(state.spacing), integer(state.patch, 4, 64)) &&
			tile.setLod(integer(levels, 1, 7), number(distance)), "地形配置无效");
		const samples = (x + 1) * (z + 1);
		expect(tile.setHeights(list(state.heights, samples).map(number)) &&
			tile.setWeights(list(state.weights, 4 * samples).map(number)), "地形采样无效");
		list(state.layers, 4).forEach((value, index) => {
			if (value === null) return;
			const data = record(value, "地形层");
			if (data.textureGuid !== undefined) {
				expect(isGuid(data.textureGuid), "地形贴图 GUID 无效");
				resources.setTerrainTexture(node, index, data.textureGuid);
			}
			const key = JSON.stringify(data);
			let layer = layers.get(key);
			if (!layer) {
				layer = new TerrainLayer();
				const path = data.textureGuid ? "" : string(data.texture);
				expect(layer.configure(color(data.tint), path, number(data.repeat)), "地形层配置无效");
				layers.set(key, layer);
			}
			expect(tile.setLayer(index, layer), "无法设置地形层");
		});
		if (state.grass !== null) {
			const data = record(state.grass, "草地配置");
			const key = JSON.stringify(data);
			let grass = grasses.get(key);
			if (!grass) {
				grass = new TerrainGrass();
				const [density, min, max, distance, seed, layer] = list(data.parameters, 6);
				expect(grass.configure(color(data.tint), number(density), number(min), number(max), number(distance),
					integer(seed, -2147483648, 2147483647), integer(layer, -1, 3)), "草地配置无效");
				grasses.set(key, grass);
			}
			expect(tile.setGrass(grass), "无法设置草地");
		}
		const densities = list(state.densities);
		expect((densities.length === samples || densities.length === 0) &&
			tile.setGrassDensities(densities.map(number)), "草地采样无效");
		resolveReferences.push(() => {
			for (const ref of list(state.neighbors).map(n => integer(n))) {
				const neighbor = terrains.get(ref);
				expect(ref !== id && neighbor && tile.connect(neighbor), "地形连接无效");
			}
		});
	}

	function materialReference(value: unknown) {
		expect(isGuid(value) || value === twoSidedMaterial, "材质引用无效");
		return value;
	}

	function restoreRenderer(node: Node, index: number, state: Record<string, unknown>, legacyMaterial?: string) {
		const mesh = state.mesh === null ? null : string(state.mesh);
		resources.setMesh(node, index, mesh);
		if (legacy) {
			resources.setMaterialSlots(node, index, [], legacyMaterial);
			return;
		}
		const slots = list(state.materials).map(value => value === null ? null : materialReference(value));
		const fallback = state.materialFallback === undefined ? undefined : materialReference(state.materialFallback);
		resources.setMaterialSlots(node, index, slots, fallback);
	}

	function restoreComponent(id: number, node: Node, value: unknown, legacyMaterial?: string) {
		const data = record(value, "组件");
		const type = string(data.type);
		expect(Object.hasOwn(types, type), "未知组件 " + type);
		const index = node.componentCount();
		const component = node.createComponent<Component>(types[type as keyof typeof types]);
		expect(component && node.setComponentProperties(index, JSON.stringify(record(data.properties, "组件属性"))), "组件属性无效");
		switch (type) {
		case "AudioSource": {
			const clip = record(data.state, "音频源数据").clip;
			expect(clip === null || isGuid(clip), "音频 GUID 无效");
			resources.setAudioClip(node, index, clip);
			break;
		}
		case "InstancedMeshDrawable": {
			restoreRenderer(node, index, record(data.state, "网格数据"), legacyMaterial);
			break;
		}
		case "SkinMeshDrawable": {
			const skin = component as SkinMeshDrawable;
			const state = record(data.state, "骨骼网格数据");
			restoreRenderer(node, index, state, legacyMaterial);
			resolveReferences.push(() => list(state.joints).forEach((ref, i) => skin.setJoint(i, ref === null ? undefined : findNode(ref))));
			break;
		}
		case "AnimationPlayer": {
			const player = component as AnimationPlayer;
			const state = record(data.state, "动画数据");
			const clip = string(state.clip);
			expect(!clip || player.load(clip), "无法打开动画 " + clip);
			player.setFrameStep(integer(state.step, 1, 0xffffffff));
			player.setHold(integer(state.hold, 1, 0x7fffffff));
			resolveReferences.push(() => {
				for (const value of list(state.targets)) {
					const target = record(value, "动画目标");
					player.addTarget(findNode(target.node), integer(target.bone, 0, 0xffffffff));
				}
			});
			break;
		}
		case "Terrain": {
			expect(!terrains.has(id), "一个节点只能有一个地形组件");
			const tile = component as Terrain;
			terrains.set(id, tile);
			if (data.state !== undefined) restoreTerrain(id, node, tile, data.state);
			break;
		}
		}
	}

	function restoreNode(value: unknown): Node {
		const data = record(value, "节点");
		const id = integer(data.id);
		expect(!nodes.has(id), "节点 ID 重复");
		const node = new Node();
		nodes.set(id, node);
		node.setName(string(data.name));
		const legacyMaterial = legacy && data.material !== undefined ? materialReference(data.material) : undefined;
		const matrix = Matrix.identity();
		list(data.local, matrixFields.length).forEach((v, i) => { matrix[matrixFields[i]] = number(v); });
		node.setLocal(matrix);
		for (const component of list(data.components)) restoreComponent(id, node, component, legacyMaterial);
		for (const value of list(data.scripts ?? [])) {
			const script = record(value, "脚本组件");
			expect(isGuid(script.script), "脚本 GUID 无效");
			expect(typeof script.component === "string" && Boolean(script.component.trim()), "脚本组件 ID 无效");
			const values = Object.entries(record(script.values, "脚本组件属性")).map(([name, field]) => {
				expect(isScriptValue(field), "脚本组件属性值无效");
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
