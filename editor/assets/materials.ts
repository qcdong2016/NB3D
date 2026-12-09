import { isRecord } from "./files";
import { isGuid } from "./meta";

export const materialSuffix = ".material";
export const isMaterialPath = (path: string) => path.toLowerCase().endsWith(materialSuffix);

export const alphaModes = ["opaque", "mask", "blend"] as const;

export interface MaterialData {
	version: 2;
	shader: "standard-lit";
	baseColor: [number, number, number, number];
	baseColorTexture: string | null;
	alphaMode: typeof alphaModes[number];
	alphaCutoff: number;
	doubleSided: boolean;
}

export function readMaterial(value: unknown): MaterialData {
	if (isRecord(value) && value.version === 1) {
		value = { ...defaultMaterial(), baseColor: value.color, baseColorTexture: value.texture };
	}
	if (!isRecord(value) || value.version !== 2 || value.shader !== "standard-lit" ||
		!Array.isArray(value.baseColor) || value.baseColor.length !== 4 ||
		!value.baseColor.every(channel => typeof channel === "number" && channel >= 0 && channel <= 1) ||
		(value.baseColorTexture !== null && !isGuid(value.baseColorTexture)) ||
		(value.alphaMode !== "opaque" && value.alphaMode !== "mask" && value.alphaMode !== "blend") ||
		typeof value.alphaCutoff !== "number" || !(value.alphaCutoff >= 0 && value.alphaCutoff <= 1) ||
		typeof value.doubleSided !== "boolean")
		throw new Error("材质格式无效");
	return {
		version: 2, shader: "standard-lit", baseColor: value.baseColor as MaterialData["baseColor"],
		baseColorTexture: value.baseColorTexture, alphaMode: value.alphaMode, alphaCutoff: value.alphaCutoff,
		doubleSided: value.doubleSided,
	};
}

export function defaultMaterial(): MaterialData {
	return { version: 2, shader: "standard-lit", baseColor: [1, 1, 1, 1], baseColorTexture: null,
		alphaMode: "opaque", alphaCutoff: 0.5, doubleSided: false };
}
