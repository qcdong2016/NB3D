import { isRecord } from "../../../editor_app/editor/assets/files";

// KTX2 vkFormat values returned by the native texture importers.
export const textureFormats = new Map<number, string>([
	[2, "RGBA4444"], [3, "BGRA4444"], [4, "RGB565"], [5, "BGR565"],
	[6, "RGBA5551"], [7, "BGRA5551"], [8, "ARGB1555"],
	[9, "R8"], [15, "R8 sRGB"], [16, "RG8"], [22, "RG8 sRGB"],
	[37, "RGBA8"], [43, "RGBA8 sRGB"], [97, "RGBA16F"],
	[1000340000, "ARGB4444"], [1000340001, "ABGR4444"],
]);

export const defaultTextureSettings = {
	sRGB: true,
	mipmaps: true,
	filter: "box" as "box" | "kaiser",
	border: false,
	preserveCoverage: false,
	alphaCutoff: 0.5,
	fade: false,
	fadeStart: 1,
	fadeEnd: 3,
};

export type TextureSettings = typeof defaultTextureSettings;

export function textureSettings(meta: unknown): TextureSettings {
	const input = isRecord(meta) && isRecord(meta.texture) ? meta.texture : {};
	const flag = (key: "sRGB" | "mipmaps" | "border" | "preserveCoverage" | "fade") =>
		typeof input[key] === "boolean" ? input[key] : defaultTextureSettings[key];
	const fadeStart = typeof input.fadeStart === "number" && Number.isInteger(input.fadeStart) &&
		input.fadeStart >= 0 && input.fadeStart < 14 ? input.fadeStart : 1;
	return {
		sRGB: flag("sRGB"),
		mipmaps: flag("mipmaps"),
		filter: input.filter === "kaiser" ? "kaiser" : "box",
		border: flag("border"),
		preserveCoverage: flag("preserveCoverage"),
		alphaCutoff: typeof input.alphaCutoff === "number" && input.alphaCutoff >= 0 && input.alphaCutoff <= 1 ? input.alphaCutoff : 0.5,
		fade: flag("fade"),
		fadeStart,
		fadeEnd: typeof input.fadeEnd === "number" && Number.isInteger(input.fadeEnd) && input.fadeEnd > fadeStart &&
			input.fadeEnd <= 14 ? input.fadeEnd : Math.max(3, fadeStart + 1),
	};
}
