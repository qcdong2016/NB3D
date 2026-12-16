import { t } from "../../core/editor/i18n";
import { text } from "./text";
import { modelTexturePath, readModelInfo } from "../../core/editor/assets/model-info";
import type { AssetEntry } from "../../core/editor/assets/database";
import type { AssetImporter } from "../../core/editor/assets/importers";
import { gltfDependencies } from "./dependencies";

const importedResources = new WeakMap<AssetEntry, Map<string, Resource>>();

export const gltfImporter: AssetImporter = {
	name: "GltfImporter",
	version: 7,
	extension: "vmodel",
	dependencies: gltfDependencies,
	resource(entry, _reference, subasset) {
		const { artifact } = entry;
		if (!artifact || !subasset || subasset.kind === "prefab") return;
		const { index } = subasset;
		const resources = {
			mesh: { type: Mesh, read: () => ModelAsset.loadMesh(artifact, index) },
			material: { type: StandardMaterial, read: () => ModelAsset.loadMaterial(artifact, index) },
			texture: { type: Texture2D, read: () => {
				const path = modelTexturePath(artifact, index);
				return path ? ResourceCache.load(Texture2D, path) : undefined;
			} },
			skeleton: { type: Skeleton, read: () => ModelAsset.loadSkeleton(artifact, index) },
			clip: { type: AnimationClip, read: () => ModelAsset.loadClip(artifact, index) },
		};
		const { type, read } = resources[subasset.kind];
		return {
			type,
			load() {
				let cache = importedResources.get(entry);
				if (!cache) importedResources.set(entry, cache = new Map());
				let value = cache.get(subasset.guid);
				if (!value && (value = read())) cache.set(subasset.guid, value);
				return { value };
			},
		};
	},
	run(source, output) {
		GltfImport.cook(source, output);
		const info = readModelInfo(JSON.parse(ModelAsset.info(output)));
		if (!info) throw new Error(t(text.invalidGltf));
		return info;
	},
	readInfo: readModelInfo,
};
