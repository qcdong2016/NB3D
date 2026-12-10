import { writeJson } from "../assets/files";
import { scanScript } from "./scan";

export function isScriptDependency(path: string) {
	return /\.(?:[cm]?[jt]sx?|json)$/i.test(path);
}

export function importScript(source: string, output: string, projectRoot: string) {
	const info = scanScript(source, projectRoot);
	if (!writeJson(output, info)) throw new Error("无法写入脚本注册信息");
	return info;
}
