import { t } from "../../../editor_app/editor/i18n";
import { text } from "../../../editor_app/editor/text";
import { registerAssetResource } from "../../../editor_app/editor/assets/importers";
import { isRecord } from "../../../editor_app/editor/assets/files";
import { isAssetReference, type AssetReference } from "../../../editor_app/editor/assets/reference";

export const standardMaterial = "res://Internal/Materials/Standard.material";
export const materialSuffix = ".material";
export const isMaterialPath = (path: string) => path.toLowerCase().endsWith(materialSuffix);

export const alphaModes = ["opaque", "mask", "blend"] as const;

export interface MaterialData {
	version: 4;
	shader: AssetReference | null;
	parameters?: Record<string, number | AssetReference | null>;
	baseColor: [number, number, number, number];
	baseColorTexture: AssetReference | null;
	alphaMode: typeof alphaModes[number];
	alphaCutoff: number;
	doubleSided: boolean;
}

export function readMaterial(value: unknown): MaterialData {
	if (!isRecord(value) || value.version !== 4 ||
		(value.shader !== null && !isAssetReference(value.shader)) ||
		(value.parameters !== undefined && (!isRecord(value.parameters) ||
			!Object.values(value.parameters).every(n => n === null || isAssetReference(n) ||
				(typeof n === "number" && Number.isFinite(Math.fround(n)))))) ||
		!Array.isArray(value.baseColor) || value.baseColor.length !== 4 ||
		!value.baseColor.every(channel => typeof channel === "number" && channel >= 0 && channel <= 1) ||
		(value.baseColorTexture !== null && !isAssetReference(value.baseColorTexture)) ||
		(value.alphaMode !== "opaque" && value.alphaMode !== "mask" && value.alphaMode !== "blend") ||
		typeof value.alphaCutoff !== "number" || !(value.alphaCutoff >= 0 && value.alphaCutoff <= 1) ||
		typeof value.doubleSided !== "boolean")
		throw new Error(t(text.invalidMaterialFormat));
	return {
		version: 4, shader: value.shader, parameters: value.parameters as MaterialData["parameters"],
		baseColor: value.baseColor as MaterialData["baseColor"],
		baseColorTexture: value.baseColorTexture, alphaMode: value.alphaMode, alphaCutoff: value.alphaCutoff,
		doubleSided: value.doubleSided,
	};
}

registerAssetResource("MaterialImporter", (entry, _reference, _subasset, database) => ({
	type: StandardMaterial,
	load() {
		const data = entry.material;
		if (!data) return { error: t(text.loadMaterialFailed) + " " + entry.path + (entry.error ? " · " + entry.error : "") };
		const material = new StandardMaterial();
		material.baseColor = new Color(...data.baseColor);
		material.alphaMode = alphaModes.indexOf(data.alphaMode);
		material.alphaCutoff = data.alphaCutoff;
		material.setDoubleSided(data.doubleSided);
		const reference = data.shader ?? database.entry(standardMaterial)?.material?.shader;
		if (reference) {
			const shader = database.entry(reference);
			const result = database.loadResource(reference, "MeshShader");
			const info = shader?.imported;
			if (!(result.value instanceof MeshShader) || info?.kind !== "shader" || !info.parameters)
				return { value: material, error: shader?.error || result.error || t(text.materialShaderMissing, {
					material: entry.path, shader: shader?.path || reference,
				}) };
			material.setShader(result.value);
			let scalar = 0, texture = 0;
			for (const { name, defaultValue } of info.parameters) {
				const value = data.parameters?.[name];
				if (defaultValue !== null) {
					material.setParameter(scalar++, typeof value === "number" ? value : defaultValue);
					continue;
				}
				if (isAssetReference(value)) {
					const image = database.texture(value);
					if (!image) return { value: material, error: t(text.materialTextureMissing, {
						material: entry.path, texture: database.assetPath(value) || value,
					}) };
					material.setParameterTexture(texture, image);
				}
				texture++;
			}
		}
		const texture = data.baseColorTexture;
		if (texture) {
			const image = database.texture(texture);
			if (!image) return { value: material, error: t(text.materialTextureMissing, {
				material: entry.path, texture: database.assetPath(texture) || texture,
			}) };
			material.setBaseColorTexture(image);
		}
		return { value: material };
	},
}));
