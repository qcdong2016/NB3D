import { t } from "../../core/editor/i18n";
import { text } from "./text";
import { readModelInfo } from "../../core/editor/assets/model-info";
import type { AssetImporter } from "../../core/editor/assets/importers";
import { gltfDependencies } from "./dependencies";

export const gltfImporter: AssetImporter = {
	name: "GltfImporter",
	version: 6,
	extension: "vmodel",
	dependencies: gltfDependencies,
	run(source, output) {
		GltfImport.cook(source, output);
		const info = readModelInfo(JSON.parse(ModelAsset.info(output)));
		if (!info) throw new Error(t(text.invalidGltf));
		return info;
	},
	readInfo: readModelInfo,
};
