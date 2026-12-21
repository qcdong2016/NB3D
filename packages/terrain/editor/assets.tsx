import { For, Show } from "solid-js";
import { registerNativeAsset } from "../../editor_app/editor/assets/native-assets";
import { draggedAssetReference } from "../../editor_app/editor/assets/drag";
import { assetReference, isAssetReference, type AssetReference } from "../../editor_app/editor/assets/reference";
import { t } from "../../editor_app/editor/i18n";
import { projects } from "../../editor_app/editor/project/store";
import { document } from "../../editor_app/editor/scene/editor-scene";
import { AssetDropField } from "../../editor_app/editor/ui/asset-drop-field";
import { ColorField } from "../../editor_app/editor/ui/color-field";
import { NumberInput, PropertyRow } from "../../editor_app/editor/ui/property-fields";
import { text } from "./text";

export function reference(value: string): AssetReference | undefined {
	return isAssetReference(value) ? value : undefined;
}

registerNativeAsset({
	name: "TerrainLayer", suffix: ".terrainlayer", importer: "TerrainLayerImporter", resource: TerrainLayer,
	get title() { return t(text.newLayer); },
	inspect(props) {
		const data = () => props.entry.nativeAsset as TerrainLayer;
		function save(tint = data().tint(), texture = data().texture(), repeat = data().repeat()) {
			const layer = new TerrainLayer();
			return layer.configure(tint, texture, repeat) && props.save(layer);
		}
		return <>
			<PropertyRow label={t(text.texture)}><AssetDropField typeLabel="Texture2D" reference={reference(data().texture())}
				accepts={entry => projects.resourceType(draggedAssetReference(entry)) === "Texture2D"}
				onDrop={entry => save(undefined, draggedAssetReference(entry))} onClear={() => save(undefined, "")} /></PropertyRow>
			<PropertyRow label={t(text.tint)}><ColorField label={t(text.tint)} alpha={false}
				read={() => {
					const c = data().tint();
					return [c.r, c.g, c.b, c.a];
				}} write={tint => save(new Color(...tint))} /></PropertyRow>
			<PropertyRow label={t(text.repeat)}><NumberInput label={t(text.repeat)}
				read={() => data().repeat()} write={repeat => save(undefined, undefined, repeat)} /></PropertyRow>
		</>;
	},
});

registerNativeAsset({
	name: "TerrainData", suffix: ".terraindata", importer: "TerrainDataImporter", resource: TerrainData,
	get title() { return t(text.newData); },
	inspect(props) {
		const data = () => props.entry.nativeAsset as TerrainData;
		const pending = () => document().resources.edits.has(assetReference(props.entry));
		function edit(change: (value: TerrainData) => boolean) {
			const copy = data().clone();
			return !!copy && change(copy) && props.save(copy);
		}
		function resize(x = data().cellsX(), z = data().cellsZ(), spacing = data().spacing()) {
			return Number.isInteger(x) && Number.isInteger(z) && edit(copy => copy.resize(x, z, spacing, copy.patchSize()));
		}
		return <Show when={!pending()} fallback={<span class="editor-hint">{t(text.pending)}</span>}>
			<Show when={data().empty()} fallback={<span>{data().cellsX()} × {data().cellsZ()} · {t(text.painted)}</span>}>
				<PropertyRow label={t(text.size) + " X"}><NumberInput label="X" read={() => data().cellsX()}
					write={value => resize(value)} /></PropertyRow>
				<PropertyRow label={t(text.size) + " Z"}><NumberInput label="Z" read={() => data().cellsZ()}
					write={value => resize(undefined, value)} /></PropertyRow>
				<PropertyRow label={t(text.spacing)}><NumberInput label={t(text.spacing)} read={() => data().spacing()}
					write={spacing => resize(undefined, undefined, spacing)} /></PropertyRow>
			</Show>
			<LayerFields data={data()} change={(i, key) => edit(copy => copy.setLayerReference(i, key))} />
			<span class="editor-hint">{t(text.editOnTerrain)}</span>
		</Show>;
	},
});

export function LayerFields(props: {
	data: TerrainData;
	change(index: number, reference: string): void;
	selected?: number;
	select?(index: number): void;
}) {
	return <For each={[0, 1, 2, 3]}>{i =>
		<PropertyRow label={t(text.layer) + " " + (i + 1)}>
			<Show when={props.select}><button class={props.selected === i ? "on" : ""} onClick={() => props.select?.(i)}>{i + 1}</button></Show>
			<AssetDropField typeLabel="TerrainLayer" reference={reference(props.data.layerReference(i))}
				accepts={entry => entry.nativeAsset instanceof TerrainLayer}
				onDrop={entry => { props.change(i, draggedAssetReference(entry)); props.select?.(i); }}
				onClear={() => props.change(i, "")} />
		</PropertyRow>
	}</For>;
}
