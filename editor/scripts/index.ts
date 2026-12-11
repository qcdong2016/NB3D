import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { parentPath, isRecord, readJson, writeText } from "../assets/files";
import { buildProjectScripts } from "./project";
import decorators from "./decorators.js?raw";
import type { ScriptProperty } from "./schema";

export const scriptIndexPath = "Library/Scripts/components.mjs";
export const scriptIndexPrefix = "export const componentsByUuid = ";

interface Registration {
	module: string;
	exportName: string;
	id: string;
	className: string;
	label: string;
	properties: ScriptProperty[];
}

function collectComponents(directory: string, entries: readonly string[]): Registration[] {
	const definitions = [...new Bun.Glob("**/*.cjs").scanSync({ cwd: directory })].map(path =>
		"[" + JSON.stringify(path.replaceAll("\\", "/")) + ", function(module, exports, require) {\n" +
		Filesystem.readText(directory + "/" + path) + "\n}]");
	const context = createContext(Object.create(null), {
		codeGeneration: { strings: false, wasm: false }, microtaskMode: "afterEvaluate",
	});
	const json = runInContext(`
		(() => {
			"use strict";
			${decorators}
			const stringify = JSON.stringify;
			const definitions = new Map([${definitions.join(",")}]);
			const loaded = new Map();
			const registrations = new Map();
			let activeModule;
			const sdk = scriptDecorators((type, component) => {
				if (registrations.has(type)) throw new Error("同一个类不能重复登记组件 " + component.className);
				registrations.set(type, { ...component, module: activeModule });
			});
			function load(name) {
				if (loaded.has(name)) return loaded.get(name).exports;
				const execute = definitions.get(name);
				if (!execute) throw new Error("脚本注册无法加载模块 " + name);
				const module = { exports: {} };
				loaded.set(name, module);
				const previous = activeModule;
				activeModule = name;
				try {
					execute(module, module.exports, specifier => {
						if (specifier === "vibe:script") return sdk;
						if (!specifier.startsWith("./") && !specifier.startsWith("../"))
							throw new Error("脚本注册无法加载外部模块 " + specifier);
						const path = name.split("/");
						path.pop();
						for (const part of specifier.split("/")) {
							if (part === "..") path.pop();
							else if (part && part !== ".") path.push(part);
						}
						return load(path.join("/"));
					});
				} finally {
					activeModule = previous;
				}
				return module.exports;
			}
			for (const entry of ${JSON.stringify(entries)}) load(entry);
			return stringify([...registrations].map(([type, component]) => {
				const exports = loaded.get(component.module)?.exports ?? {};
				const exportName = Object.keys(exports).find(name => exports[name] === type);
				if (exportName === undefined) throw new Error("组件类必须由定义它的脚本导出 " + component.className);
				return { ...component, exportName };
			}));
		})()
	`, context, { filename: "vibe-script-index", timeout: 1000 });
	return JSON.parse(json);
}

function componentUuid(guid: string, id: string) {
	const namespace = Uint8Array.from(guid.match(/../g)!, byte => Number.parseInt(byte, 16));
	const hash = createHash("sha1").update(namespace).update(id).digest("hex");
	const variant = ((Number.parseInt(hash[16]!, 16) & 3) | 8).toString(16);
	return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-${variant}${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export function buildScriptIndex(root: string, scripts: readonly { path: string; guid?: string }[]) {
	const index = root + "/" + scriptIndexPath;
	const cache = parentPath(index);
	const kind = Filesystem.pathKind(cache);
	if (kind !== "directory" && (kind !== "missing" || !Filesystem.createDirectory(cache, true)))
		throw new Error("脚本构建目录不可用");
	const directory = mkdtempSync(cache + "/build-").replaceAll("\\", "/");
	try {
		buildProjectScripts(root, directory);
		const manifest = readJson(directory + "/.vite/manifest.json");
		if (!isRecord(manifest)) throw new Error("缺少 Vite 构建清单");
		const entries = new Map<string, string>();
		for (const { path, guid } of scripts) {
			const entry = manifest[path];
			if (!guid || !isRecord(entry) || entry.isEntry !== true || typeof entry.file !== "string" || entries.has(entry.file))
				throw new Error("无法关联脚本构建入口 " + path);
			entries.set(entry.file, guid);
		}
		const components = Object.create(null);
		for (const { module, id, ...data } of collectComponents(directory, [...entries.keys()])) {
			const guid = entries.get(module);
			if (!guid) throw new Error("组件类必须由定义它的 Assets 脚本导出 " + data.className);
			const uuid = componentUuid(guid, id);
			if (Object.hasOwn(components, uuid)) throw new Error("同一个脚本的组件 ID 必须唯一 " + id);
			components[uuid] = {
				script: "uid://" + guid, entry: "./" + directory.slice(cache.length + 1) + "/" + module, componentId: id, ...data,
			};
		}
		if (!writeText(index, scriptIndexPrefix + JSON.stringify(components, null, 2) + ";\n"))
			throw new Error("无法写入脚本组件索引");
	} catch (error) {
		rmSync(directory, { recursive: true, force: true });
		throw error;
	}
}
