import { t } from "../../core/editor/i18n";
import { isRecord } from "../../core/editor/assets/files";
import type { AssetImporter } from "../../core/editor/assets/importers";
import { meshPreview } from "../../core/editor/assets/previews";

export const objImporter: AssetImporter = {
	name: "MeshImporter",
	version: 2,
	extension: "vmesh",
	preview: meshPreview,
	run(source, output) {
		const [vertices, triangles, subMeshes] = Mesh.importObj(source, output);
		return { kind: "mesh", vertices, triangles, subMeshes };
	},
	readInfo(value) {
		if (!isRecord(value) || value.kind !== "mesh" || typeof value.vertices !== "number" ||
			typeof value.triangles !== "number" || !Number.isSafeInteger(value.triangles) ||
			value.triangles <= 0 || value.vertices !== value.triangles * 3 ||
			typeof value.subMeshes !== "number" || !Number.isSafeInteger(value.subMeshes) ||
			value.subMeshes <= 0 || value.subMeshes > value.triangles) return;
		return { kind: "mesh", vertices: value.vertices, triangles: value.triangles, subMeshes: value.subMeshes };
	},
};
