import { isRecord } from "./files";
import { isGuid } from "./meta";

export const materialSuffix = ".material";
export const isMaterialPath = (path: string) => path.toLowerCase().endsWith(materialSuffix);

export interface MaterialData {
	version: 1;
	color: [number, number, number, number];
	texture: string | null;
}

export function readMaterial(value: unknown): MaterialData {
	if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.color) || value.color.length !== 4 ||
		!value.color.every(channel => typeof channel === "number" && channel >= 0 && channel <= 1) ||
		(value.texture !== null && !isGuid(value.texture)))
		throw new Error("材质格式无效");
	return { version: 1, color: value.color as MaterialData["color"], texture: value.texture };
}

export function defaultMaterial(): MaterialData {
	return { version: 1, color: [1, 1, 1, 1], texture: null };
}
