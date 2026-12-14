import { t } from "../i18n";
import { Show, type JSX } from "solid-js";
import type { AssetEntry } from "./database";
import { basename } from "./files";
import { AudioPreviewPlayer } from "../../../audio/editor/audio-preview";
import { MeshAssetPreview } from "./mesh-preview";

function PreviewLayout(props: { entry: AssetEntry; visual?: JSX.Element; children?: JSX.Element }) {
	return (
		<>
			{props.visual}
			<div class="asset-fields">
				<div class="asset-preview-caption">
					<span>{basename(props.entry.path)}</span>
					<span>{props.entry.importer}</span>
				</div>
				{props.children}
				<Show when={props.entry.guid}><span id="asset-guid">{props.entry.guid}</span></Show>
				<Show when={props.entry.error}><span class="editor-error">{props.entry.error}</span></Show>
			</div>
		</>
	);
}

export function defaultPreview(entry: AssetEntry) {
	return <PreviewLayout entry={entry} />;
}

export function texturePreview(entry: AssetEntry) {
	const info = entry.imported;
	if (info?.kind !== "texture") return defaultPreview(entry);
	const scale = Math.min(84 / info.width, 60 / info.height);
	return <PreviewLayout entry={entry} visual={entry.artifact
		? <img class="asset-preview-image" src={entry.artifact} alt=""
			style={{ width: (info.width * scale) + "px", height: (info.height * scale) + "px" }} />
		: undefined}>
		<span>{info.width} × {info.height} · {info.format}</span>
	</PreviewLayout>;
}

export function meshPreview(entry: AssetEntry) {
	const info = entry.imported;
	if (info?.kind !== "mesh") return defaultPreview(entry);
	return <div class="mesh-asset-preview">
		<MeshAssetPreview entry={entry} />
		<PreviewLayout entry={entry}>
			<span>{t("meshStats", { triangles: info.triangles, vertices: info.vertices, submeshes: info.subMeshes })}</span>
		</PreviewLayout>
	</div>;
}

export function shaderPreview(entry: AssetEntry) {
	const info = entry.imported;
	if (info?.kind !== "shader") return defaultPreview(entry);
	return <PreviewLayout entry={entry}><span>{t("shaderEntryPoints", { count: info.entries })}</span></PreviewLayout>;
}

export function scriptPreview(entry: AssetEntry) {
	const info = entry.imported;
	if (info?.kind !== "script") return defaultPreview(entry);
	return <PreviewLayout entry={entry}><span>{t("scriptComponentCount", { count: info.components.length })}</span></PreviewLayout>;
}

export function audioPreview(entry: AssetEntry) {
	const info = entry.imported;
	if (info?.kind !== "audio") return defaultPreview(entry);
	return <PreviewLayout entry={entry}>
		{entry.artifact ? <AudioPreviewPlayer path={entry.artifact} duration={info.duration} />
			: <span>{info.duration.toFixed(2)} {t("secondsUnit")}</span>}
	</PreviewLayout>;
}
