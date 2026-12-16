import { t } from "../../core/editor/i18n";
import { text } from "./text";
import { isRecord, writeJson } from "../../core/editor/assets/files";
import type { AssetImporter, ImportContext } from "../../core/editor/assets/importers";

import { isShaderSource, shaderSources } from "./slang";

const snapshots = new WeakMap<ImportContext, ReturnType<typeof shaderSources>>();
function shaders(context: ImportContext) {
	let snapshot = snapshots.get(context);
	if (!snapshot) {
		snapshot = shaderSources(context.sources.filter(file => isShaderSource(file.path)));
		snapshots.set(context, snapshot);
	}
	return snapshot;
}

export const slangImporter: AssetImporter = {
	name: "SlangImporter",
	version: 2,
	extension: "vshader",
	cacheKey: (context, _guid, sourceHash) => sourceHash() + "-" + shaders(context).fingerprint(),
	run(source, output, context) {
		const shader = shaders(context).compile(source);
		if (!writeJson(output, shader)) throw new Error(t(text.couldNotWriteTheShaderImportCache));
		return { kind: "shader", entries: shader.entries.length };
	},
	readInfo(value) {
		if (!isRecord(value) || value.kind !== "shader" || typeof value.entries !== "number" ||
			!Number.isSafeInteger(value.entries) || value.entries < 0) return;
		return { kind: "shader", entries: value.entries };
	},
};
