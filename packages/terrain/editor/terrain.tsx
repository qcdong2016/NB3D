import { t, type Message } from "../../core/editor/i18n";
import { text } from "./text";
import { batch, createSignal, For, Show } from "solid-js";
import { NumberInput, PropertyRow } from "../../core/editor/ui/property-fields";

type Mode = "view" | "raise" | "lower" | "layer" | "grass" | "eraseGrass";
const modes: { id: Mode; label: string }[] = [
	{ id: "view", get label() { return t(text.navigate); } }, { id: "raise", get label() { return t(text.raise); } }, { id: "lower", get label() { return t(text.lower); } },
	{ id: "layer", get label() { return t(text.paintLayer); } }, { id: "grass", get label() { return t(text.paintGrass); } }, { id: "eraseGrass", get label() { return t(text.eraseGrass); } },
];
const [mode, setMode] = createSignal<Mode>("view");
const [radius, setRadius] = createSignal(6);
const [strength, setStrength] = createSignal(0.35);
const [layer, setLayer] = createSignal(1);
const [linkSource, setLinkSource] = createSignal<{ node: Node; terrain: Terrain }>();
const [linkMessage, setLinkMessage] = createSignal<Message>();

export const terrainBrush = { mode, radius };

export function resetTerrainTools() {
	batch(() => {
		setMode("view");
		setLinkSource(undefined);
		setLinkMessage(undefined);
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
		return source && source.node.id() !== props.node.id() && app.mainViewport()?.sceneRoot()?.contains(source.node) ? source : undefined;
	};
	return (
		<>
			<Show when={configured()} fallback={<button id="editor-terrain-initialize" onClick={() => {
				if (props.initialize()) refresh(value => value + 1);
			}}>{t(text.loadDefaultTerrain)}</button>}>
				<PropertyRow label={t(text.size)}>
					<span>{props.terrain.cellsX()} × {props.terrain.cellsZ()} · {t(text.terrainPatchCount, { count: props.terrain.patchCount() })}</span>
				</PropertyRow>
				<button id="editor-terrain-focus" onClick={props.focus}>{t(text.frameTerrain)}</button>
				<Show when={editable()} fallback={<span class="editor-hint">{t(text.terrainBrushAlignmentHint)}</span>}>
					<div class="editor-terrain-modes">
						<For each={modes}>{item => <button id={"editor-terrain-" + item.id}
							class={mode() === item.id ? "on" : ""} aria-pressed={mode() === item.id ? "true" : "false"}
							onClick={() => setMode(item.id)}>{item.label}</button>}</For>
					</div>
					<PropertyRow label={t(text.radius)}><NumberInput label={t(text.brushRadius)} read={radius} write={value => {
						if (!(value >= 0.5 && value <= 128)) return false;
						setRadius(value);
						return true;
					}} /></PropertyRow>
					<PropertyRow label={t(text.intensity)}><NumberInput label={t(text.brushStrength)} read={strength} write={value => {
						if (!(value > 0 && value <= 1)) return false;
						setStrength(value);
						return true;
					}} /></PropertyRow>
					<Show when={mode() === "layer"}>
						<PropertyRow label={t(text.layer)}><For each={[t(text.grass), t(text.dirt), t(text.rock), t(text.sand)]}>{(name, i) =>
							<button class={layer() === i() ? "on" : ""} onClick={() => setLayer(i())}>{name}</button>
						}</For></PropertyRow>
					</Show>
					<button onClick={() => {
						setLinkSource({ node: props.node, terrain: props.terrain });
						setLinkMessage(text.selectAnAdjacentTerrainToConnect);
					}}>{t(text.setAsConnectionSource)}</button>
					<Show when={other()}>{source => <div class="editor-terrain-modes">
						<button onClick={() => {
							const linked = source().terrain.connect(props.terrain);
							if (linked) props.onEdit();
							setLinkMessage(linked ? text.terrainConnected : text.terrainConnectionFailed);
						}}>{t(text.connectTo, { terrain: source().node.name() || t(text.terrain) })}</button>
						<button onClick={() => { source().terrain.disconnect(props.terrain); props.onEdit(); setLinkMessage(text.terrainDisconnected); }}>{t(text.disconnect)}</button>
					</div>}</Show>
					<Show when={linkMessage()}>{message => <span class="editor-hint">{t(message())}</span>}</Show>
				</Show>
			</Show>
		</>
	);
}
