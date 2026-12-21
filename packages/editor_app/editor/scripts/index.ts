import { t } from "../i18n";
import { text } from "../text";
import { isRecord, parentPath, readJson, writeJson } from "../assets/files";
import { editorAsset, editorBindings } from "../runtime/paths";
import { isGuid } from "../assets/meta";
import { ScriptReflection, type ScriptSource } from "./reflection";
import type { ScriptComponent } from "./schema";

export const scriptIndexPath = "Library/Scripts/components.json";
const version = 3;

export interface ScriptIndex {
	version: number;
	key: string;
	scripts: Record<string, unknown>;
}

export function scriptIndexKey(configuration: string, inputs: readonly ScriptSource[]) {
	const sdk = Filesystem.contentHash(editorAsset("project-template/nb3d-script.d.ts"));
	const bindings = Filesystem.contentHash(editorBindings());
	return Bun.SHA256.hash(JSON.stringify([version, "bun-scan-v2", Bun.version, sdk, bindings, configuration, inputs]), "hex");
}

export function readScriptIndex(root: string): ScriptIndex | undefined {
	const value = readJson(root + "/" + scriptIndexPath);
	if (isRecord(value) && value.version === version && typeof value.key === "string" && isRecord(value.scripts))
		return { version, key: value.key, scripts: value.scripts };
}

export function updateScriptIndex(root: string, sources: readonly ScriptSource[],
	key: string, reflection: ScriptReflection) {
	const scripts: Record<string, ScriptComponent> = Object.create(null);
	for (const source of sources) {
		if (source.guid && !isGuid(source.guid)) throw new Error(t(text.invalidScriptComponentIndex));
	}
	for (const descriptor of reflection.collect(sources)) {
		const guid = descriptor.script.slice("uid://".length);
		scripts[guid] = {
			exportName: descriptor.exportName,
			label: descriptor.label,
			properties: descriptor.properties,
		};
	}

	const file = root + "/" + scriptIndexPath;
	const folder = parentPath(file);
	if (Filesystem.pathKind(folder) !== "directory" && !Filesystem.createDirectory(folder, true))
		throw new Error(t(text.scriptBuildDirectoryUnavailable));
	const index = { version, key, scripts };
	if (!writeJson(file, index)) throw new Error(t(text.couldNotWriteTheScriptComponentIndex));
	return index;
}
