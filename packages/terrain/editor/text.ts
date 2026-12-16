import type { Message } from "../../core/editor/i18n";
import { text as shared } from "../../core/editor/text";

export const text = {
	brushRadius: {
		cn: "笔刷半径",
		en: "Brush radius",
	},
	brushStrength: {
		cn: "笔刷强度",
		en: "Brush strength",
	},
	connectTo: {
		cn: "连接到 {{terrain}}",
		en: "Connect to {{terrain}}",
	},
	couldNotLoadTerrainTexture: {
		cn: "无法加载地形贴图",
		en: "Could not load terrain texture",
	},
	couldNotSetGrass: {
		cn: "无法设置草地",
		en: "Could not set grass",
	},
	couldNotSetTerrainLayer: {
		cn: "无法设置地形层",
		en: "Could not set terrain layer",
	},
	dirt: {
		cn: "泥土",
		en: "Dirt",
	},
	disconnect: {
		cn: "解除连接",
		en: "Disconnect",
	},
	eraseGrass: {
		cn: "清草",
		en: "Erase grass",
	},
	frameTerrain: {
		cn: "聚焦地形",
		en: "Frame Terrain",
	},
	grass: {
		cn: "草地",
		en: "Grass",
	},
	grassConfiguration: {
		cn: "草地配置",
		en: "grass configuration",
	},
	intensity: shared.intensity,
	invalidGrassConfiguration: {
		cn: "草地配置无效",
		en: "Invalid grass configuration",
	},
	invalidGrassSamples: {
		cn: "草地采样无效",
		en: "Invalid grass samples",
	},
	invalidTerrainConfiguration: {
		cn: "地形配置无效",
		en: "Invalid terrain configuration",
	},
	invalidTerrainConnection: {
		cn: "地形连接无效",
		en: "Invalid terrain connection",
	},
	invalidTerrainLayerConfiguration: {
		cn: "地形层配置无效",
		en: "Invalid terrain layer configuration",
	},
	invalidTerrainSamples: {
		cn: "地形采样无效",
		en: "Invalid terrain samples",
	},
	invalidTerrainTextureReference: {
		cn: "地形贴图引用无效",
		en: "Invalid terrain texture reference",
	},
	layer: {
		cn: "图层",
		en: "Layer",
	},
	loadDefaultTerrain: {
		cn: "加载默认地形",
		en: "Load Default Terrain",
	},
	lower: {
		cn: "降低",
		en: "Lower",
	},
	navigate: {
		cn: "浏览",
		en: "Navigate",
	},
	oneTerrainPerNode: {
		cn: "一个节点只能有一个地形组件",
		en: "A node can only have one terrain component",
	},
	paintGrass: {
		cn: "种草",
		en: "Paint grass",
	},
	paintLayer: {
		cn: "涂层",
		en: "Paint layer",
	},
	radius: shared.radius,
	raise: {
		cn: "抬高",
		en: "Raise",
	},
	rock: {
		cn: "岩石",
		en: "Rock",
	},
	sand: {
		cn: "沙地",
		en: "Sand",
	},
	selectAnAdjacentTerrainToConnect: {
		cn: "请选择要连接的相邻地形",
		en: "Select an adjacent terrain to connect",
	},
	setAsConnectionSource: {
		cn: "设为连接源",
		en: "Set as Connection Source",
	},
	size: {
		cn: "尺寸",
		en: "Size",
	},
	terrain: shared.terrain,
	terrainBrushAlignmentHint: {
		cn: "笔刷需要平移对齐的地形。将节点旋转清零、缩放恢复为 1 后可编辑。",
		en: "The brush requires axis-aligned terrain. Reset the node rotation to zero and its scale to 1 to paint.",
	},
	terrainConnected: {
		cn: "地形已连接",
		en: "Terrain connected",
	},
	terrainConnectionFailed: {
		cn: "连接失败。请对齐完整边缘并使用相同间距和图层。",
		en: "Could not connect terrain. Align the entire edge and use matching spacing and layers.",
	},
	terrainData: {
		cn: "地形数据",
		en: "terrain data",
	},
	terrainDisconnected: {
		cn: "已解除连接",
		en: "Terrain disconnected",
	},
	terrainLayer: {
		cn: "地形层",
		en: "terrain layer",
	},
	terrainPatchCount: {
		cn: "{{count}} 个区块",
		en: "Patches: {{count}}",
	},
	unindexedTerrainTexture: {
		cn: "地形贴图未加入资源库",
		en: "Terrain texture is missing from the asset database:",
	},
} satisfies Record<string, Message>;
