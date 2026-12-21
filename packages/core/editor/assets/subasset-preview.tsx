import { textureFormats } from "./texture-settings";
import { createMemo, Show } from "solid-js";
import { t } from "../../../editor_app/editor/i18n";
import { text } from "../../../editor_app/editor/text";
import type { AssetEntry } from "../../../editor_app/editor/assets/database";
import { projects } from "../../../editor_app/editor/project/store";
import { MeshViewport } from "./mesh-preview";
import { modelSubassetName, type IndexedModelSubasset, type ModelSubasset } from "./model-info";
import { modelTexturePath } from "./model-info";
import { PreviewLayout } from "../../../editor_app/editor/assets/preview-layout";

export function modelSubassetType(subasset: ModelSubasset) {
	switch (subasset.kind) {
	case "prefab": return t(text.modelPrefabType);
	case "skeleton": return t(text.modelSkeletonType);
	case "mesh": return t(subasset.data.skeleton !== undefined ? text.skinnedMesh : text.mesh);
	case "material": return t(text.modelMaterialType);
	case "texture": return t(text.modelTextureType);
	case "clip": return t(text.modelAnimationClip);
	}
}

export function ModelSubassetDetails(props: { item: ModelSubasset }) {
	const item = props.item;
	switch (item.kind) {
	case "prefab": return <span>{t(text.modelPrefabStats, { count: item.data.nodeCount })}</span>;
	case "skeleton": return <span>{t(text.modelSkeletonStats, { count: item.resource.jointCount() })}</span>;
	case "mesh": return <span>{t(text.meshStats, {
		triangles: item.data.triangles, vertices: item.data.vertices, submeshes: item.data.subMeshes,
	})}</span>;
	case "clip": return <span>{t(text.modelClipStats, { duration: item.data.duration.toFixed(2), targets: item.data.targets.length })}</span>;
	case "material":
		if ("reference" in item.data) return <span>{item.data.reference}</span>;
		return <span>{t(text.modelBaseColor, {
			rgba: item.data.baseColor.map(value => value.toFixed(2)).join(", "),
		})}</span>;
	case "texture": return <span>{item.data.width} × {item.data.height} · {textureFormats.get(item.data.format)}</span>;
	}
}

export function ModelSubassetPreview(props: { entry: AssetEntry; item: IndexedModelSubasset }) {
	const item = props.item;
	const mesh = createMemo(() => {
		if (item.kind !== "mesh" || !props.entry.artifact) return;
		if (props.entry.imported?.kind === "mesh") return projects.importedMesh(props.entry.path);
		return ModelAsset.loadMesh(props.entry.artifact, item.index, true);
	});
	const image = createMemo(() => {
		const index = item.kind === "texture" ? item.index : undefined;
		const info = props.entry.imported;
		if (index === undefined || !props.entry.artifact || info?.kind !== "model") return;
		const texture = info.textures[index];
		if (!texture) return;
		const path = modelTexturePath(props.entry.artifact, index);
		const scale = Math.min(84 / texture.width, 60 / texture.height);
		return path ? { path, width: texture.width * scale, height: texture.height * scale } : undefined;
	});
	const details = () => <PreviewLayout entry={props.entry} guid={item.guid} title={modelSubassetName(item)} type={modelSubassetType(item)} visual={
			<Show when={image()}>{texture => <img class="asset-preview-image" src={texture().path} alt=""
				style={{ width: texture().width + "px", height: texture().height + "px" }} />}</Show>
		}>
		<ModelSubassetDetails item={item} />
	</PreviewLayout>;
	return <Show when={mesh()} keyed fallback={details()}>
		{value => <div class="mesh-asset-preview"><MeshViewport mesh={value} />{details()}</div>}
	</Show>;
}
