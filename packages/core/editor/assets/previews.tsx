import { t } from "../i18n";
import { text } from "../text";
import type { JSX } from "solid-js";
import type { AssetEntry } from "./database";
import type { ImportInfo } from "./importers";
import type { IndexedModelSubasset } from "./model-info";
import { PreviewLayout } from "./preview-layout";
import { ModelSubassetPreview } from "./subasset-preview";
import { MaterialPreview } from "./material-preview";
import { MeshAssetPreview } from "./mesh-preview";

export function defaultPreview(entry: AssetEntry) {
	return <PreviewLayout entry={entry} />;
}

function texturePreview(entry: AssetEntry) {
	const info = entry.imported;
	if (info?.kind !== "texture") return defaultPreview(entry);
	const scale = Math.min(84 / info.width, 60 / info.height);
	return <PreviewLayout entry={entry} type={t(text.texture)} visual={entry.artifact
		? <img class="asset-preview-image" src={entry.artifact} alt="" data-base-level={entry.texture?.fade ? "true" : undefined}
			style={{ width: (info.width * scale) + "px", height: (info.height * scale) + "px" }} />
		: undefined}>
		<span>{info.width} × {info.height} · {info.format}</span>
	</PreviewLayout>;
}

function meshPreview(entry: AssetEntry) {
	const info = entry.imported;
	if (info?.kind !== "mesh") return defaultPreview(entry);
	return <div class="mesh-asset-preview">
		<MeshAssetPreview entry={entry} />
		<PreviewLayout entry={entry} type={t(text.mesh)}>
			<span>{t(text.meshStats, { triangles: info.triangles, vertices: info.vertices, submeshes: info.subMeshes })}</span>
		</PreviewLayout>
	</div>;
}

function shaderPreview(entry: AssetEntry) {
	const info = entry.imported;
	if (info?.kind !== "shader") return defaultPreview(entry);
	return <PreviewLayout entry={entry} type={t(text.shaderResource)}><span>{t(text.shaderEntryPoints, { count: info.entries })}</span></PreviewLayout>;
}

function scriptPreview(entry: AssetEntry) {
	const info = entry.imported;
	if (info?.kind !== "script") return defaultPreview(entry);
	return <PreviewLayout entry={entry} type={t(text.scriptResource)}><span>{info.component?.label ?? t(text.scriptResource)}</span></PreviewLayout>;
}

function modelPreview(entry: AssetEntry) {
	const info = entry.imported;
	if (info?.kind !== "model") return defaultPreview(entry);
	return <PreviewLayout entry={entry} type={t(text.modelResource)}>
		<span>{t(text.modelStats, { meshes: info.meshes, triangles: info.triangles, clips: info.clips.length })}</span>
	</PreviewLayout>;
}

type ResourceKind = ImportInfo["kind"] | IndexedModelSubasset["kind"];
type ResourcePreview = (entry: AssetEntry, subasset?: IndexedModelSubasset) => JSX.Element;

function subassetPreview(entry: AssetEntry, item?: IndexedModelSubasset) {
	return item ? <ModelSubassetPreview entry={entry} item={item} /> : defaultPreview(entry);
}

const previews = new Map<ResourceKind, ResourcePreview>([
	["texture", (entry, item) => item ? subassetPreview(entry, item) : texturePreview(entry)],
	["mesh", (entry, item) => item ? subassetPreview(entry, item) : meshPreview(entry)],
	["shader", shaderPreview],
	["script", scriptPreview],
	["model", modelPreview],
	["material", (entry, item) => <MaterialPreview entry={entry} item={item} />],
	["clip", subassetPreview],
	["prefab", subassetPreview],
	["skeleton", subassetPreview],
]);

export function registerResourcePreview(kind: ResourceKind, preview: ResourcePreview) {
	previews.set(kind, preview);
}

export function resourcePreview(entry: AssetEntry, subasset?: IndexedModelSubasset) {
	const kind = subasset?.kind ?? (entry.material ? "material" : entry.imported?.kind);
	return (kind ? previews.get(kind) ?? defaultPreview : defaultPreview)(entry, subasset);
}
