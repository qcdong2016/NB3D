import { writeFileSync } from "node:fs";
import { t } from "../../editor_app/editor/i18n";
import { text } from "./text";
import { isRecord, writeJson } from "../../editor_app/editor/assets/files";
import type { AssetImporter, ImportContext } from "../../editor_app/editor/assets/importers";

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
	version: 11,
	resource({ artifact, imported }) {
		if (!artifact || imported?.kind !== "shader") return;
		if (imported.pass) return { type: PassShader, load: () => ({ value: ResourceCache.load(PassShader, artifact) }) };
		if (imported.parameters)
			return { type: MeshShader, load: () => ({ value: ResourceCache.load(MeshShader, artifact) }) };
	},
	extension: "vshader",
	cacheKey: (context, _guid, sourceHash) => sourceHash() + "-" + shaders(context).fingerprint(),
	run(source, output, context) {
		const shader = shaders(context).compile(source);
		if ("binary" in shader) {
			writeFileSync(output, shader.binary.toBytes());
			if ("pass" in shader) return { kind: "shader", entries: shader.entries, pass: shader.pass };
			return { kind: "shader", entries: shader.entries, parameters: shader.parameters };
		}
		if (!writeJson(output, shader)) throw new Error(t(text.couldNotWriteTheShaderImportCache));
		return { kind: "shader", entries: shader.entries.length };
	},
	readInfo(value) {
		if (!isRecord(value) || value.kind !== "shader" || typeof value.entries !== "number" ||
			!Number.isSafeInteger(value.entries) || value.entries < 0) return;
		if (typeof value.pass === "string") return { kind: "shader", entries: value.entries, pass: value.pass };
		const parameters = value.parameters;
		if (parameters === undefined) return { kind: "shader", entries: value.entries };
		if (!Array.isArray(parameters) || parameters.length > 20 || !parameters.every(p =>
			isRecord(p) && typeof p.name === "string" &&
			(p.defaultValue === null || (typeof p.defaultValue === "number" && Number.isFinite(p.defaultValue))))) return;
		return { kind: "shader", entries: value.entries, parameters };
	},
};
