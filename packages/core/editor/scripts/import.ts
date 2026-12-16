import { t } from "../i18n";
import { text } from "../text";
import { writeJson } from "../assets/files";
import { readScriptIndex, type ScriptIndex } from "./index";
import { readScriptInfo, type ScriptInfo } from "./schema";

interface ScriptArtifact {
	hash: string;
	info: ScriptInfo;
}

export function scriptArtifacts(root: string, previous?: ScriptIndex) {
	let index = previous;
	const artifacts = new Map<string, ScriptArtifact>();
	return (guid: string): ScriptArtifact => {
		const cached = artifacts.get(guid);
		if (cached) return cached;
		index ??= readScriptIndex(root);
		if (!index) throw new Error(t(text.theScriptComponentIndexHasNotBeenBuilt));
		const info = readScriptInfo({ kind: "script", components: index.scripts[guid] ?? [] });
		if (!info) throw new Error(t(text.invalidScriptComponentIndex));
		const artifact = { info, hash: Bun.SHA256.hash(JSON.stringify(info), "hex") };
		artifacts.set(guid, artifact);
		return artifact;
	};
}

export function importScript(artifact: ScriptArtifact, output: string) {
	if (!writeJson(output, artifact.info)) throw new Error(t(text.couldNotWriteScriptRegistrationData));
	return artifact.info;
}
