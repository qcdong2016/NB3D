import { t } from "../../editor_app/editor/i18n";
import { text } from "./text";
import { standardMaterial } from "../../core/editor/assets/materials";
import { assetReference } from "../../editor_app/editor/assets/reference";
import { isRecord } from "../../editor_app/editor/assets/files";
import type { AssetImporter } from "../../editor_app/editor/assets/importers";

export const objImporter: AssetImporter = {
	name: "MeshImporter",
	version: 2,
	extension: "vmesh",
	model(info, name) {
		if (info.kind !== "mesh") return;
		const { vertices, triangles, subMeshes } = info;
		return {
			kind: "model", meshes: 1, triangles, roots: [0], clips: [], skeletons: [], textures: [],
			nodes: { 0: {
				name, children: [], part: 0, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
				materials: Array<number>(subMeshes).fill(0),
			} },
			parts: [{ name: "Mesh", vertices, triangles, subMeshes }],
			materials: [{ name: "Standard", reference: standardMaterial }],
		};
	},
	resource(entry, _reference, item, database) {
		const { artifact } = entry;
		if (!artifact) return;
		if (item?.kind === "material" && "reference" in item.data) {
			const { reference } = item.data;
			return { type: StandardMaterial, load: () => database.loadResource(reference, "StandardMaterial") };
		}
		if (item && item.kind !== "mesh") return;
		// Parent and mesh child share the same cached geometry and canonical source path.
		return { type: Mesh, load: () => ({ value: Mesh.loadImported(assetReference(entry), artifact) }) };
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
