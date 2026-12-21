import { errorMessage } from "../../editor_app/editor/assets/database";
import { draggedAssetReference, type DraggedAsset } from "../../editor_app/editor/assets/drag";
import { isAssetReference, subassetReference, type AssetReference } from "../../editor_app/editor/assets/reference";
import { updateProject } from "../../editor_app/editor/project/state";
import { document, editor, setDocumentError } from "../../editor_app/editor/scene/editor-scene";
import { documentKind } from "../../editor_app/editor/scene/scene-document";
import { AssetDropField } from "../../editor_app/editor/ui/asset-drop-field";
import { LayerFields, reference as assetKey } from "./assets";
import { addressMode, createTerrainAsset, fillNeighbors, setAddressMode, setFillNeighbors } from "./neighbors";
import { connected, currentTile, painted, snapshot, stage } from "./runtime";
import { t, type Message } from "../../editor_app/editor/i18n";
import { text } from "./text";
import { batch, createSignal, For, Show } from "solid-js";
import { Dropdown } from "../../editor_app/editor/ui/dropdown";
import { Checkbox, NumberInput, PropertyRow } from "../../editor_app/editor/ui/property-fields";

const tabs = ["view", "neighbors", "sculpt", "layer", "grass", "tree"] as const;
type Tab = typeof tabs[number];
const tabLabels = { view: text.navigate, neighbors: text.neighbors, sculpt: text.sculpt, layer: text.paintLayer, grass: text.paintGrass, tree: text.tree };
const tools = ["raise", "lower", "smooth", "flatten"] as const;
type SculptTool = typeof tools[number];
const [tab, setTab] = createSignal<Tab>("view");
const [tool, setTool] = createSignal<SculptTool>("raise");
const [erase, setErase] = createSignal(false);
const mode = () => tab() === "sculpt" ? tool() : tab();
const [height, setHeight] = createSignal(0);
const [radius, setRadius] = createSignal(6);
const [strength, setStrength] = createSignal(0.35);
const [layer, setLayer] = createSignal(0);
const [prototypes, setPrototypes] = createSignal({ grass: 0, tree: 0 });
const [linkSource, setLinkSource] = createSignal<{ node: Node; terrain: Terrain }>();
const [linkMessage, setLinkMessage] = createSignal<Message>();

export const terrainBrush = { mode, radius };

export function resetTerrainTools() {
	batch(() => {
		setTab("view");
		setTool("raise");
		setErase(false);
		setPrototypes({ grass: 0, tree: 0 });
		setLinkSource(undefined);
		setLinkMessage(undefined);
	});
}

export function loadDefaultTerrain(terrain: Terrain) {
	const node = terrain.getNode();
	if (!node) return false;
	try {
		const key = createTerrainAsset();
		document().resources.setAsset(node, terrain.nodeIndex(), "data", key);
		updateProject();
		editor.resourceEdited();
		setTool("raise");
		setTab(terrain.brushEditable() ? "sculpt" : "view");
		return true;
	} catch (error) {
		setDocumentError(errorMessage(error));
		return false;
	}
}

function vegetationKind() {
	const page = tab();
	return page === "grass" || page === "tree" ? page : undefined;
}

function selected(data: TerrainData) {
	const kind = vegetationKind();
	if (!kind) return -1;
	const index = prototypes()[kind];
	return data.prototypeKind(index) === kind ? index : data.findPrototype(kind);
}

function setPrototype(index: number) {
	const kind = vegetationKind();
	if (kind) setPrototypes(current => ({ ...current, [kind]: index }));
}

export function applyTerrainBrush(terrain: Terrain, x: number, z: number, shift: boolean) {
	const node = terrain.getNode();
	const tile = node && currentTile(node);
	if (!tile) return false;
	const size = radius(), weight = strength();
	const group = connected(tile);
	if (vegetationKind()) {
		const index = selected(tile.data);
		if (index < 0) return false;
		const removing = erase() || shift;
		const changed = new Set<typeof tile>();
		for (const target of group) {
			const slot = target === tile ? index :
				target.data.findPrototype(tile.data.prototypeKind(index), tile.data.prefabReference(index));
			if (slot >= 0 && target.terrain.paintVegetation(slot, x, z, size, removing ? -weight : weight)) changed.add(target);
		}
		if (!changed.size) return false;
		painted(changed);
		return true;
	}
	let changed: boolean;
	switch (mode()) {
	case "layer": changed = terrain.paint(x, z, size, layer(), weight); break;
	case "raise": case "lower": changed = terrain.sculpt(x, z, size, weight * (mode() === "lower" || shift ? -2 : 2)); break;
	case "smooth": changed = terrain.smooth(x, z, size, weight); break;
	case "flatten": changed = terrain.flatten(x, z, size, weight, height()); break;
	default: return false;
	}
	if (changed) painted(group);
	return changed;
}

function prefabReference(entry: DraggedAsset) {
	if (documentKind(entry.path) === "prefab") return draggedAssetReference(entry);
	const child = entry.subasset ?? entry.subassets?.find(item => item.kind === "prefab");
	return child?.kind === "prefab" ? subassetReference(child) : undefined;
}

function VegetationFields(props: {
	kind: "grass" | "tree";
	data: TerrainData;
	change: (edit: (data: TerrainData) => boolean) => boolean;
}) {
	const [confirm, setConfirm] = createSignal<number>();
	const index = () => selected(props.data);
	const fields = ["separation", "minScale", "maxScale"] as const;
	const slots = () => Array.from({ length: props.data.prototypeCount() }, (_, i) => i)
		.filter(i => props.data.prototypeKind(i) === props.kind);
	function update(i: number, field: typeof fields[number] | "prefab", value: number | string) {
		return props.change(data => data.editPrototype(i,
			field === "prefab" ? String(value) : data.prefabReference(i),
			field === "separation" ? Number(value) : data.separation(i),
			field === "minScale" ? Number(value) : data.minScale(i),
			field === "maxScale" ? Number(value) : data.maxScale(i)));
	}
	return <>
		<For each={slots()}>{(slot, order) =>
			<PropertyRow label={"Prefab " + (order() + 1)}>
				<button class={index() === slot ? "on" : ""} onClick={() => { setConfirm(undefined); setPrototype(slot); }}>{order() + 1}</button>
				<AssetDropField typeLabel="Prefab" reference={assetKey(props.data.prefabReference(slot))} accepts={entry => !!prefabReference(entry)}
					onDrop={entry => update(slot, "prefab", prefabReference(entry)!)} />
			</PropertyRow>
		}</For>
		<Show when={props.data.prototypeCount() < 64}>
			<PropertyRow label={t(text.addPrefab)}><AssetDropField typeLabel="Prefab" accepts={entry => !!prefabReference(entry)}
				onDrop={entry => {
					const next = props.data.prototypeCount();
					if (props.change(data => data.addPrototype(props.kind, prefabReference(entry)!))) setPrototype(next);
				}} /></PropertyRow>
		</Show>
		<Show when={index() >= 0}>
			<For each={fields}>{key => <PropertyRow label={t(text[key])}>
				<NumberInput label={t(text[key])} read={() => props.data[key](index())}
					write={value => update(index(), key, value)} />
			</PropertyRow>}</For>
			<button onClick={() => {
				const i = index();
				if (confirm() !== i) return setConfirm(i);
				if (!props.change(data => data.removePrototype(i))) return;
				setPrototypes(current => ({
					grass: current.grass > i ? current.grass - 1 : current.grass,
					tree: current.tree > i ? current.tree - 1 : current.tree,
				}));
				setConfirm(undefined);
			}}>{t(confirm() === index() ? text.removeAll : text.remove)}</button>
		</Show>
	</>;
}

export function TerrainInspector(props: {
	node: Node;
	terrain: Terrain;
	focus: () => void;
	initialize: () => boolean;
	trackTransform: () => void;
	onEdit: () => void;
}) {
	const tile = () => currentTile(props.node);
	const reference = () => {
		tile();
		const key = document().resources.asset(props.node, props.terrain.nodeIndex(), "data");
		return isAssetReference(key) ? key : undefined;
	};
	const assign = (key: AssetReference | null) => {
		for (const target of tile() ? connected(tile()!) : []) {
			if (target.node.id() !== props.node.id() && key === target.key) {
				setLinkMessage(text.terrainConnectionFailed);
				return;
			}
		}
		document().resources.setAsset(props.node, props.terrain.nodeIndex(), "data", key);
		editor.resourceEdited();
	};
	const editable = () => { props.trackTransform(); return tile() && props.terrain.brushEditable(); };
	const other = () => {
		const source = linkSource();
		return source && source.node.id() !== props.node.id() && app.mainViewport()?.sceneRoot()?.contains(source.node) ? source : undefined;
	};
	return (
		<>
			<PropertyRow label={t(text.terrainData)}>
				<AssetDropField typeLabel="TerrainData" reference={reference()}
					accepts={entry => entry.nativeAsset instanceof TerrainData}
					onDrop={entry => assign(draggedAssetReference(entry))} onClear={() => assign(null)} />
			</PropertyRow>
			<Show when={tile()} fallback={<button id="editor-terrain-initialize" onClick={props.initialize}>
				{t(text.loadDefaultTerrain)}</button>}>
				<PropertyRow label={t(text.size)}>
					<span>{tile()!.data.cellsX()} × {tile()!.data.cellsZ()} · {t(text.terrainPatchCount, { count: props.terrain.patchCount() })}</span>
				</PropertyRow>
				<button id="editor-terrain-focus" onClick={props.focus}>{t(text.frameTerrain)}</button>
				<Show when={editable()} fallback={<span class="editor-hint">{t(text.terrainBrushAlignmentHint)}</span>}>
					<div class="editor-terrain-modes" role="tablist" aria-label={t(text.terrain)}>
						<For each={tabs}>{page => <button id={"editor-terrain-" + page} role="tab"
							class={tab() === page ? "on" : ""} aria-selected={tab() === page ? "true" : "false"}
							onClick={() => {
								if (tab() !== page) setErase(false);
								const frame = tab() === "neighbors" || page === "neighbors";
								setTab(page);
								if (frame) props.focus();
							}}>{t(tabLabels[page])}</button>}</For>
					</div>
					<Show when={tab() === "view"}>
						<button onClick={() => {
							setLinkSource({ node: props.node, terrain: props.terrain });
							setLinkMessage(text.selectAnAdjacentTerrainToConnect);
						}}>{t(text.setAsConnectionSource)}</button>
						<Show when={other()}>{source => <div class="editor-terrain-modes">
							<button onClick={() => {
								const first = currentTile(source().node);
								const keys = first && new Set([...connected(first)].map(target => target.key));
								const linked = keys && ![...connected(tile()!)].some(target => keys.has(target.key)) &&
									source().terrain.connect(props.terrain);
								if (linked) { painted(connected(tile()!)); props.onEdit(); }
								setLinkMessage(linked ? text.terrainConnected : text.terrainConnectionFailed);
							}}>{t(text.connectTo, { terrain: source().node.name() || t(text.terrain) })}</button>
							<button onClick={() => { source().terrain.disconnect(props.terrain); props.onEdit(); setLinkMessage(text.terrainDisconnected); }}>{t(text.disconnect)}</button>
						</div>}</Show>
					</Show>
					<Show when={tab() === "neighbors"}>
						<span class="editor-hint">{t(text.neighborHelp)}</span>
						<PropertyRow label={t(text.fillNeighbors)}>
							<Checkbox label={t(text.fillNeighbors)} checked={fillNeighbors()} onChange={setFillNeighbors} />
						</PropertyRow>
						<Show when={fillNeighbors()}>
							<PropertyRow label={t(text.addressMode)}>
								<Dropdown label={t(text.addressMode)} value={addressMode()} onChange={setAddressMode}
									options={[{ value: "clamp", label: t(text.clamp) }, { value: "mirror", label: t(text.mirror) }]} />
							</PropertyRow>
						</Show>
					</Show>
					<Show when={tab() !== "view" && tab() !== "neighbors"}>
						<Show when={tab() === "sculpt"}>
							<PropertyRow label={t(text.tool)}>
								<Dropdown label={t(text.tool)} value={tool()} onChange={setTool}
									options={tools.map(value => ({ value, label: t(text[value]) }))} />
							</PropertyRow>
						</Show>
						<Show when={vegetationKind()} keyed>{kind => {
							const label = () => t(kind === "grass" ? text.eraseGrass : text.eraseTree);
							return <PropertyRow label={label()}>
								<Checkbox label={label()} checked={erase()} onChange={setErase} />
							</PropertyRow>;
						}}</Show>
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
						<Show when={mode() === "flatten"}>
							<PropertyRow label={t(text.height)}><NumberInput label={t(text.height)} read={height} write={value => {
								if (!(Math.abs(value) <= 1e6)) return false;
								setHeight(value);
								return true;
							}} /></PropertyRow>
						</Show>
						<Show when={mode() === "layer"}>
							<LayerFields data={tile()!.data} selected={layer()} select={setLayer} change={(i, key) => {
								for (const target of connected(tile()!)) {
									const data = snapshot(target);
									data.setLayerReference(i, key);
									stage(target, data);
								}
								editor.resourceEdited();
							}} />
							<Show when={!tile()!.data.layerReference(layer())}><span class="editor-hint">{t(text.noLayer)}</span></Show>
						</Show>
						<Show when={vegetationKind()} keyed>{kind =>
							<VegetationFields kind={kind} data={tile()!.data} change={edit => {
								const current = tile()!;
								const data = snapshot(current);
								if (!edit(data)) return false;
								stage(current, data);
								editor.resourceEdited();
								return true;
							}} />}
						</Show>
					</Show>
					<Show when={linkMessage()}>{message => <span class="editor-hint">{t(message())}</span>}</Show>
				</Show>
			</Show>
		</>
	);
}
