import { t } from "../../../editor_app/editor/i18n";
import { text } from "../../../editor_app/editor/text";
import type { AssetEntry } from "../../../editor_app/editor/assets/database";
import type { IndexedModelSubasset } from "./model-info";
import { PreviewLayout } from "../../../editor_app/editor/assets/preview-layout";
import { ModelSubassetPreview } from "./subasset-preview";
import { MaterialPreview } from "./material-preview";
import { MeshAssetPreview } from "./mesh-preview";
import { defaultPreview, registerResourcePreview } from "../../../editor_app/editor/assets/previews";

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

function modelPreview(entry: AssetEntry) {
	const info = entry.imported;
	if (info?.kind !== "model") return defaultPreview(entry);
	return <PreviewLayout entry={entry} type={t(text.modelResource)}>
		<span>{t(text.modelStats, { meshes: info.meshes, triangles: info.triangles, clips: info.clips.length })}</span>
	</PreviewLayout>;
}

function subassetPreview(entry: AssetEntry, item?: IndexedModelSubasset) {
	return item ? <ModelSubassetPreview entry={entry} item={item} /> : defaultPreview(entry);
}

registerResourcePreview("texture", (entry, item) => item ? subassetPreview(entry, item) : texturePreview(entry));
registerResourcePreview("mesh", (entry, item) => item ? subassetPreview(entry, item) : meshPreview(entry));
registerResourcePreview("shader", shaderPreview);
registerResourcePreview("model", modelPreview);
registerResourcePreview("material", (entry, item) => <MaterialPreview entry={entry} item={item} />);
registerResourcePreview("clip", subassetPreview);
registerResourcePreview("prefab", subassetPreview);
registerResourcePreview("skeleton", subassetPreview);
