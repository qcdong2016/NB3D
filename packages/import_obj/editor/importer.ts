import { t } from "../../core/editor/i18n";
import { text } from "./text";
import { isRecord } from "../../core/editor/assets/files";
import type { AssetImporter } from "../../core/editor/assets/importers";

export const objImporter: AssetImporter = {
	name: "MeshImporter",
	version: 2,
	extension: "vmesh",
	resource({ artifact }, reference) {
		return artifact ? { type: Mesh, load: () => ({ value: Mesh.loadImported(reference, artifact) }) } : undefined;
	},
	run(source, output) {
		try {
			const [vertices, triangles, subMeshes] = ObjImport.cook(source, output);
			return { kind: "mesh", vertices, triangles, subMeshes };
		} catch (cause) {
			const details = cause instanceof Error ? cause.message : String(cause);
			throw new Error(t(text.couldNotImportObj, { details }), { cause });
		}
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
