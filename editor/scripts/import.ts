import { isRecord, parentPath, writeJson } from "../assets/files";
import { scriptIndexPath, scriptIndexPrefix } from "./index";
import { readScriptInfo, type ScriptInfo } from "./schema";

interface ScriptArtifact {
	hash: string;
	info: ScriptInfo;
}

function readIndex(root: string) {
	const filename = root + "/" + scriptIndexPath;
	if (Filesystem.pathKind(filename) === "missing") throw new Error("尚未生成脚本组件索引");
	const index = Filesystem.readText(filename);
	if (!index.startsWith(scriptIndexPrefix) || !index.endsWith(";\n")) throw new Error("脚本组件索引无效");
	const components: unknown = JSON.parse(index.slice(scriptIndexPrefix.length, -2));
	if (!isRecord(components)) throw new Error("脚本组件索引无效");
	const scripts = new Map<string, unknown[]>();
	for (const [uuid, component] of Object.entries(components)) {
		if (!isRecord(component) || typeof component.script !== "string" || typeof component.entry !== "string" ||
			!component.entry.startsWith("./") || !component.entry.endsWith(".cjs") || component.entry.includes("\\") ||
			component.entry.slice(2).split("/").some(part => !part || part === ".." || part === "."))
			throw new Error("脚本组件索引无效");
		if (Filesystem.pathKind(parentPath(filename) + component.entry.slice(1)) !== "file")
			throw new Error("缺少脚本构建产物");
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
		if (!info) throw new Error("脚本组件索引无效");
		return { info, hash: Bun.SHA256.hash(JSON.stringify(info), "hex") };
	};
}

export function importScript(artifact: ScriptArtifact, output: string) {
	if (!writeJson(output, artifact.info)) throw new Error("无法写入脚本注册信息");
	return artifact.info;
}
