import { createMemo, Show } from "solid-js";
import { t } from "../i18n";
import type { AssetEntry } from "./database";
import { MeshFramebuffer } from "./mesh-preview";
import { modelSubassetName, type ModelSubasset } from "./model-info";
import { PreviewLayout } from "./preview-layout";

export function modelSubassetType(subasset: ModelSubasset) {
	switch (subasset.kind) {
	case "mesh": return t(subasset.data.skinned ? "skinnedMesh" : "mesh");
	case "material": return t("modelMaterialType");
	case "texture": return t("modelTextureType");
	case "clip": return t("modelAnimationClip");
	}
}

export function ModelSubassetDetails(props: { item: ModelSubasset }) {
	const item = props.item;
	switch (item.kind) {
	case "mesh": return <span>{t("meshStats", {
		triangles: item.data.triangles, vertices: item.data.vertices, submeshes: item.data.subMeshes,
	})}</span>;
	case "clip": return <span>{t("modelClipStats", { duration: item.data.duration.toFixed(2), targets: item.data.targets.length })}</span>;
	case "material": return <span>{t("modelBaseColor", {
		rgba: item.data.baseColor.map(value => value.toFixed(2)).join(", "),
	})}</span>;
	case "texture": return <span>{item.data.width} × {item.data.height} · RGBA8</span>;
	}
}

function texturePreviewPath(artifact: string, index: number) {
	const output = artifact + ".texture-" + index + ".png";
	if (Filesystem.pathKind(output) === "file") return output;
	const temporary = output + ".tmp-" + Filesystem.randomToken();
	try {
		if (ModelAsset.exportTexture(artifact, index, temporary) && Filesystem.rename(temporary, output)) return output;
	} finally {
		Filesystem.remove(temporary);
	}
}

export function ModelSubassetPreview(props: { entry: AssetEntry; item: ModelSubasset }) {
	const item = props.item;
	const mesh = createMemo(() => item.kind === "mesh" && !item.data.skinned && props.entry.artifact
		? ModelAsset.loadMesh(props.entry.artifact, item.index) : undefined);
	const image = createMemo(() => {
		const index = item.kind === "texture" ? item.index : item.kind === "material" ? item.data.texture : undefined;
		const info = props.entry.imported;
		if (index === undefined || !props.entry.artifact || info?.kind !== "model") return;
		const texture = info.textures[index];
		if (!texture) return;
		const path = texturePreviewPath(props.entry.artifact, index);
		const scale = Math.min(84 / texture.width, 60 / texture.height);
		return path ? { path, width: texture.width * scale, height: texture.height * scale } : undefined;
	});
	const details = () => <PreviewLayout entry={props.entry} title={modelSubassetName(item)} type={modelSubassetType(item)} visual={
			<Show when={image()}>{texture => <img class="asset-preview-image" src={texture().path} alt=""
				style={{ width: texture().width + "px", height: texture().height + "px" }} />}</Show>
		}>
		<ModelSubassetDetails item={item} />
	</PreviewLayout>;
	return <Show when={mesh()} keyed fallback={<div class="asset-preview-content">{details()}</div>}>
		{value => <div class="asset-preview-content asset-preview-with-mesh">
			<div class="mesh-asset-preview"><MeshFramebuffer mesh={value} />{details()}</div>
		</div>}
	</Show>;
}
