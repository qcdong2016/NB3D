import { t } from "../i18n";
import { isRecord, parentPath, writeJson } from "../assets/files";
import { scriptIndexPath, scriptIndexPrefix } from "./index";
import { readScriptInfo, type ScriptInfo } from "./schema";

interface ScriptArtifact {
	hash: string;
	info: ScriptInfo;
}

function readIndex(root: string) {
	const filename = root + "/" + scriptIndexPath;
	if (Filesystem.pathKind(filename) === "missing") throw new Error(t("theScriptComponentIndexHasNotBeenBuilt"));
	const index = Filesystem.readText(filename);
	if (!index.startsWith(scriptIndexPrefix) || !index.endsWith(";\n")) throw new Error(t("invalidScriptComponentIndex"));
	const components: unknown = JSON.parse(index.slice(scriptIndexPrefix.length, -2));
	if (!isRecord(components)) throw new Error(t("invalidScriptComponentIndex"));
	const scripts = new Map<string, unknown[]>();
	for (const [uuid, component] of Object.entries(components)) {
		if (!isRecord(component) || typeof component.script !== "string" || typeof component.entry !== "string" ||
			!component.entry.startsWith("./") || !component.entry.endsWith(".cjs") || component.entry.includes("\\") ||
			component.entry.slice(2).split("/").some(part => !part || part === ".." || part === "."))
			throw new Error(t("invalidScriptComponentIndex"));
		if (Filesystem.pathKind(parentPath(filename) + component.entry.slice(1)) !== "file")
			throw new Error(t("scriptBuildOutputMissing"));
		const definitions = scripts.get(component.script) ?? [];
		definitions.push({ uuid, id: component.componentId, label: component.label, properties: component.properties });
		scripts.set(component.script, definitions);
	}
	return scripts;
}

export function scriptBuild(root: string) {
	let index: ReturnType<typeof readIndex> | undefined;
	return (guid: string): ScriptArtifact => {
		index ??= readIndex(root);
		const info = readScriptInfo({ kind: "script", components: index.get("uid://" + guid) ?? [] });
		if (!info) throw new Error(t("invalidScriptComponentIndex"));
		return { info, hash: Bun.SHA256.hash(JSON.stringify(info), "hex") };
	};
}

export function importScript(artifact: ScriptArtifact, output: string) {
	if (!writeJson(output, artifact.info)) throw new Error(t("couldNotWriteScriptRegistrationData"));
	return artifact.info;
}
