import { defaultTextureSettings, textureFormats } from "./texture-settings";
import { t } from "../../../editor_app/editor/i18n";
import { text } from "../../../editor_app/editor/text";
import { isRecord } from "../../../editor_app/editor/assets/files";
import type { AssetImporter } from "../../../editor_app/editor/assets/importers";

export const textureImporter: AssetImporter = {
	name: "TextureImporter",
	version: 6,
	extension: "ktx2",
	cacheKey: (context, _guid, sourceHash) => Bun.SHA256.hash(JSON.stringify([sourceHash(), context.texture]), "hex"),
	resource({ artifact }) {
		return artifact ? { type: Texture2D, load: () => ({ value: ResourceCache.load(Texture2D, artifact) }) } : undefined;
	},
	run(source, output, { texture: settings = defaultTextureSettings }) {
		const [width, height, vkFormat] = app.transcodeImageKtx(source, output, settings.sRGB, settings.mipmaps,
			settings.filter === "kaiser", settings.border, settings.preserveCoverage, settings.alphaCutoff,
			settings.fade, settings.fadeStart, settings.fadeEnd);
		const format = textureFormats.get(vkFormat);
		if (!width || !height || !format) throw new Error(t(text.textureImportFailed));
		return { kind: "texture", width, height, format };
	},
	readInfo(value) {
		if (!isRecord(value) || typeof value.width !== "number" || value.width <= 0 ||
			typeof value.height !== "number" || value.height <= 0 || typeof value.format !== "string") return;
		return { kind: "texture", width: value.width, height: value.height, format: value.format };
	},
};
