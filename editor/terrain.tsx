import { batch, createSignal, For, Show } from "solid-js";
import { DetailSection, NumberInput, PropertyRow } from "./ui/property-fields";

type Mode = "view" | "raise" | "lower" | "layer" | "grass" | "eraseGrass";
const modes: { id: Mode; label: string }[] = [
	{ id: "view", label: "浏览" }, { id: "raise", label: "抬高" }, { id: "lower", label: "降低" },
	{ id: "layer", label: "涂层" }, { id: "grass", label: "种草" }, { id: "eraseGrass", label: "清草" },
];
const [mode, setMode] = createSignal<Mode>("view");
const [radius, setRadius] = createSignal(6);
const [strength, setStrength] = createSignal(0.35);
const [layer, setLayer] = createSignal(1);
const [linkSource, setLinkSource] = createSignal<{ node: Node; terrain: Terrain }>();
const [linkMessage, setLinkMessage] = createSignal("");

export const terrainBrush = { mode, radius };
export const terrainBrushHint = "左键使用笔刷 · Ctrl + 拖动旋转视角 · 滚轮缩放";

export function resetTerrainTools() {
	batch(() => {
		setMode("view");
		setLinkSource(undefined);
		setLinkMessage("");
	});
}

let defaults: { layers: TerrainLayer[]; grass: TerrainGrass } | undefined;

export function loadDefaultTerrain(terrain: Terrain) {
	const size = 64;
	if (terrain.patchCount()) return false;
	if (!defaults) {
		const layers = [[0.31, 0.55, 0.26], [0.63, 0.48, 0.30], [0.45, 0.47, 0.49], [0.78, 0.73, 0.58]]
			.map(([r, g, b]) => {
				const layer = new TerrainLayer();
				layer.configure(new Color(r, g, b));
				return layer;
			});
		const grass = new TerrainGrass();
		grass.configure(new Color(0.46, 0.79, 0.23), 2, 0.35, 0.85, 95, 73);
		defaults = { layers, grass };
	}
	const heights = Array.from({ length: (size + 1) ** 2 }, (_, i) => {
		const x = i % (size + 1), z = Math.floor(i / (size + 1));
		// Leave the border flat so another default tile can be aligned alongside it.
		const edge = Math.min(1, Math.min(x, z, size - x, size - z) / 8);
		return edge * (1.7 * Math.sin(x * 0.11) * Math.cos(z * 0.09) + 4 * Math.exp(-((x - 34) ** 2 + (z - 34) ** 2) / 190));
	});
	const loaded = terrain.configure(size, size, 1, 16) && terrain.setHeights(heights) &&
		defaults.layers.every((item, index) => terrain.setLayer(index, item)) && terrain.setGrass(defaults.grass);
	if (loaded) setMode(terrain.brushEditable() ? "raise" : "view");
	return loaded;
}

export function applyTerrainBrush(terrain: Terrain, x: number, z: number) {
	const size = radius(), weight = strength();
	switch (mode()) {
	case "raise": return terrain.sculpt(x, z, size, weight * 2);
	case "lower": return terrain.sculpt(x, z, size, -weight * 2);
	case "layer": return terrain.paint(x, z, size, layer(), weight);
	case "grass": return terrain.paintGrass(x, z, size, weight);
	case "eraseGrass": return terrain.paintGrass(x, z, size, -weight);
	default: return false;
	}
}

export function TerrainInspector(props: {
	node: Node;
	terrain: Terrain;
	focus: () => void;
	initialize: () => boolean;
	transformRevision: number;
	onEdit: () => void;
}) {
	const [revision, refresh] = createSignal(0);
	const configured = () => { revision(); return props.terrain.patchCount() > 0; };
	const editable = () => { revision(); props.transformRevision; return props.terrain.brushEditable(); };
	const other = () => {
		const source = linkSource();
		return source && source.node.id() !== props.node.id() && app.sceneRoot()?.contains(source.node) ? source : undefined;
	};
	return (
		<DetailSection title="Terrain · 地形">
			<Show when={configured()} fallback={<button id="editor-terrain-initialize" onClick={() => {
				if (props.initialize()) refresh(value => value + 1);
			}}>加载默认地形</button>}>
				<PropertyRow label="尺寸">
					<span>{props.terrain.cellsX()} × {props.terrain.cellsZ()} · {props.terrain.patchCount()} Patch</span>
				</PropertyRow>
				<button id="editor-terrain-focus" onClick={props.focus}>聚焦地形</button>
				<Show when={editable()} fallback={<span class="editor-hint">笔刷需要平移对齐的地形。将节点旋转清零、缩放恢复为 1 后可编辑。</span>}>
					<div class="editor-terrain-modes">
						<For each={modes}>{item => <button id={"editor-terrain-" + item.id}
							class={mode() === item.id ? "on" : ""} aria-pressed={mode() === item.id ? "true" : "false"}
							onClick={() => setMode(item.id)}>{item.label}</button>}</For>
					</div>
					<PropertyRow label="半径"><NumberInput label="笔刷半径" read={radius} write={value => {
						if (!(value >= 0.5 && value <= 128)) return false;
						setRadius(value);
						return true;
					}} /></PropertyRow>
					<PropertyRow label="强度"><NumberInput label="笔刷强度" read={strength} write={value => {
						if (!(value > 0 && value <= 1)) return false;
						setStrength(value);
						return true;
					}} /></PropertyRow>
					<Show when={mode() === "layer"}>
						<PropertyRow label="图层"><For each={["草地", "泥土", "岩石", "沙地"]}>{(name, i) =>
							<button class={layer() === i() ? "on" : ""} onClick={() => setLayer(i())}>{name}</button>
						}</For></PropertyRow>
					</Show>
					<button onClick={() => {
						setLinkSource({ node: props.node, terrain: props.terrain });
						setLinkMessage("请选择要连接的相邻地形");
					}}>设为连接源</button>
					<Show when={other()}>{source => <div class="editor-terrain-modes">
						<button onClick={() => {
							const linked = source().terrain.connect(props.terrain);
							if (linked) props.onEdit();
							setLinkMessage(linked ? "地形已连接" : "连接失败。请对齐完整边缘并使用相同间距和图层。");
						}}>连接到 {source().node.name() || "地形"}</button>
						<button onClick={() => { source().terrain.disconnect(props.terrain); props.onEdit(); setLinkMessage("已解除连接"); }}>解除连接</button>
					</div>}</Show>
					<Show when={linkMessage()}><span class="editor-hint">{linkMessage()}</span></Show>
				</Show>
			</Show>
		</DetailSection>
	);
}
