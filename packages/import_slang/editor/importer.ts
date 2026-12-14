import { t } from "../../core/editor/i18n";
import { isRecord, writeJson } from "../../core/editor/assets/files";
import type { AssetImporter } from "../../core/editor/assets/importers";
import { shaderPreview } from "../../core/editor/assets/previews";

export const slangImporter: AssetImporter = {
	name: "SlangImporter",
	version: 2,
	extension: "vshader",
	preview: shaderPreview,
	cacheKey: (context, _guid, sourceHash) => sourceHash() + "-" + context.shaders.fingerprint(),
	run(source, output, context) {
		const shader = context.shaders.compile(source);
		if (!writeJson(output, shader)) throw new Error(t("couldNotWriteTheShaderImportCache"));
		return { kind: "shader", entries: shader.entries.length };
	},
	readInfo(value) {
		if (!isRecord(value) || value.kind !== "shader" || typeof value.entries !== "number" ||
			!Number.isSafeInteger(value.entries) || value.entries < 0) return;
		return { kind: "shader", entries: value.entries };
	},
};
