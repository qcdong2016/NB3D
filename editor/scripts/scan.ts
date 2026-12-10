import { realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";
import decorators from "./decorators.js?raw";
import { readScriptInfo } from "./schema";

const sdk = "vibe:script";
const timeout = 1000;

export function scanScript(source: string, projectRoot: string) {
	const entry = realpathSync(source);
	const root = realpathSync(projectRoot);
	const assets = realpathSync(join(root, "Assets"));
	const resolutionHost = { ...ts.sys, getCurrentDirectory: () => root };
	const compilerOptions: ts.CompilerOptions = { moduleResolution: ts.ModuleResolutionKind.Bundler };
	const config = join(root, "tsconfig.json");
	if (ts.sys.fileExists(config)) {
		const loaded = ts.readConfigFile(config, ts.sys.readFile);
		if (loaded.error) throw new Error(ts.flattenDiagnosticMessageText(loaded.error.messageText, "\n"));
		const parsed = ts.convertCompilerOptionsFromJson(loaded.config.compilerOptions ?? {}, root);
		if (parsed.errors.length) throw new Error(ts.flattenDiagnosticMessageText(parsed.errors[0].messageText, "\n"));
		Object.assign(compilerOptions, parsed.options);
	}

	const modules = new Map<string, { code: string; imports: Record<string, string> }>();

	function collect(file: string) {
		if (modules.has(file)) return;
		const text = ts.sys.readFile(file);
		if (text === undefined) throw new Error("无法读取脚本 " + file);
		if (file.toLowerCase().endsWith(".json")) {
			modules.set(file, { code: `module.exports = JSON.parse(${JSON.stringify(text)});`, imports: {} });
			return;
		}
		const { outputText: code, diagnostics } = ts.transpileModule(text, {
			fileName: file,
			compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
			reportDiagnostics: true,
		});
		const error = diagnostics?.find(item => item.category === ts.DiagnosticCategory.Error);
		if (error) throw new Error(file + "\n" + ts.flattenDiagnosticMessageText(error.messageText, "\n"));
		const imports: Record<string, string> = Object.create(null);
		modules.set(file, { code, imports });
		const dependencies = ts.preProcessFile(code, true, true).importedFiles;
		if (file === entry && !dependencies.some(item => item.fileName === sdk)) return;
		for (const { fileName: specifier } of dependencies) {
			if (specifier === sdk) continue;
			const resolved = ts.resolveModuleName(specifier, file, compilerOptions, resolutionHost).resolvedModule;
			if (!resolved || resolved.isExternalLibraryImport || /\.d\.[cm]?ts$/i.test(resolved.resolvedFileName))
				throw new Error("脚本注册只能导入项目 Assets 中的运行时模块：" + specifier);
			const dependency = realpathSync(resolved.resolvedFileName);
			const path = relative(assets, dependency);
			if (!path || isAbsolute(path) || path === ".." || path.startsWith(".." + sep))
				throw new Error("脚本依赖位于项目 Assets 之外：" + specifier);
			imports[specifier] = dependency;
			collect(dependency);
		}
	}

	collect(entry);
	const entryModule = modules.get(entry);
	if (!entryModule || !ts.preProcessFile(entryModule.code, true, true).importedFiles.some(item => item.fileName === sdk))
		return { kind: "script" as const, components: [] };

	// Build the module loader inside the context so project code never receives a host function or object.
	const definitions = [...modules].map(([file, module]) =>
		`[${JSON.stringify(file)}, [function(module, exports, require) {\n${module.code}\n}, ${JSON.stringify(module.imports)}]]`);
	const context = createContext(Object.create(null), {
		codeGeneration: { strings: false, wasm: false },
		microtaskMode: "afterEvaluate",
	});
	const json: unknown = runInContext(`
		(() => {
			"use strict";
			${decorators}
			const stringify = JSON.stringify;
			const entry = ${JSON.stringify(entry)};
			const definitions = new Map([${definitions.join(",")}]);
			const loaded = new Map();
			const components = [];
			function load(file) {
				const existing = loaded.get(file);
				if (existing) return existing.exports;
				const [execute, imports] = definitions.get(file);
				const module = { exports: {} };
				loaded.set(file, module);
				execute(module, module.exports, specifier => {
					if (specifier === ${JSON.stringify(sdk)}) {
						return scriptDecorators(component => { if (file === entry) components.push(component); });
					}
					if (!Object.hasOwn(imports, specifier)) throw new Error("未声明的脚本依赖：" + specifier);
					return load(imports[specifier]);
				});
				return module.exports;
			}
			load(entry);
			return stringify({ kind: "script", components });
		})()
	`, context, { filename: entry, timeout });
	const info = typeof json === "string" && readScriptInfo(JSON.parse(json));
	if (!info) throw new Error("脚本组件或属性的注册信息无效，组件 ID 在文件中必须唯一");
	return info;
}
