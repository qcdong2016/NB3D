import type { Message } from "../../editor_app/editor/i18n";
import { text as shared } from "../../editor_app/editor/text";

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
	disconnect: {
		cn: "解除连接",
		en: "Disconnect",
	},
	eraseGrass: {
		cn: "擦除细节",
		en: "Erase details",
	},
	frameTerrain: {
		cn: "聚焦地形",
		en: "Frame Terrain",
	},
	intensity: shared.intensity,
	invalidGrassConfiguration: {
		cn: "植被配置无效",
		en: "Invalid vegetation configuration",
	},
	invalidGrassSamples: {
		cn: "植被采样无效",
		en: "Invalid vegetation samples",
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
	layer: {
		cn: "图层",
		en: "Layer",
	},
	loadDefaultTerrain: {
		cn: "创建地形数据",
		en: "Create Terrain Data",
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
		cn: "地表细节",
		en: "Paint details",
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
		cn: "连接失败。请使用独立地形数据、相同间距和图层，并对齐边缘。",
		en: "Could not connect terrain. Use separate data with aligned edges, matching spacing and layers.",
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
	neighbors: { cn: "创建相邻地形", en: "Create Neighbor Terrain" },
	neighborHint: {
		cn: "点击加号创建 · 点击已有地形切换 · Ctrl + 拖动旋转视角",
		en: "Click + to create · Click terrain to select · Ctrl + drag to orbit",
	},
	neighborHelp: {
		cn: "点击带加号的方块创建相邻地形，当前选择不变。点击已有地形可查看它周围的空位。",
		en: "Click a + tile to add a neighbor without changing the selection. Click an existing terrain to see its available slots.",
	},
	fillNeighbors: { cn: "填充相邻高度", en: "Fill from neighbors" },
	addressMode: { cn: "填充方式", en: "Address mode" },
	clamp: { cn: "延伸边缘", en: "Clamp" },
	mirror: { cn: "镜像", en: "Mirror" },
	sculpt: { cn: "雕刻", en: "Sculpt" },
	tool: { cn: "雕刻工具", en: "Sculpt tool" },
	smooth: { cn: "平滑", en: "Smooth" },
	flatten: { cn: "设定高度", en: "Set height" },
	height: { cn: "目标高度", en: "Target height" },
	newLayer: { cn: "新建地形层", en: "New Terrain Layer" },
	newData: { cn: "新建地形数据", en: "New Terrain Data" },
	texture: { cn: "贴图", en: "Texture" },
	tint: { cn: "颜色", en: "Tint" },
	repeat: { cn: "平铺尺寸", en: "Tile size" },
	spacing: { cn: "网格间距", en: "Cell spacing" },
	painted: { cn: "已绘制，尺寸锁定", en: "Painted terrain, size locked" },
	editOnTerrain: { cn: "在地形组件中绘制高度、图层和植被。", en: "Paint heights, layers and vegetation on a Terrain component." },
	tree: { cn: "种树", en: "Paint trees" },
	eraseTree: { cn: "擦树", en: "Erase trees" },
	addPrefab: { cn: "添加预制体", en: "Add prefab" },
	separation: { cn: "最小间距", en: "Minimum spacing" },
	minScale: { cn: "最小缩放", en: "Minimum scale" },
	maxScale: { cn: "最大缩放", en: "Maximum scale" },
	missingPrefab: { cn: "需要含静态网格的预制体", en: "Expected a prefab with static meshes" },
	pending: { cn: "请先保存场景中的地形修改。", en: "Save pending terrain changes first." },
	remove: { cn: "移除", en: "Remove" },
	removeAll: { cn: "确认移除原型及其实例", en: "Remove prototype and instances" },
	noLayer: { cn: "请先拖入地形层。", en: "Drop a terrain layer first." },
	noData: { cn: "找不到地形数据", en: "Missing terrain data" },
} satisfies Record<string, Message>;
