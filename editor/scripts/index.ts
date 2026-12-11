import { t } from "../i18n";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { parentPath, isRecord, readJson, writeText } from "../assets/files";
import { buildProjectScripts } from "./project";
import decorators from "./decorators.js?raw";
import { isValueType, matchesScriptValue, type ScriptProperty, vectorLengths } from "./schema";
import { assignable } from "../inspector/reflected-fields";

export const scriptIndexPath = "Library/Scripts/components.mjs";
export const scriptIndexPrefix = "export const componentsByUuid = ";

interface Registration {
	module: string;
	exportName: string;
	id: string;
	className: string;
	label: string;
	properties: (Omit<ScriptProperty, "kind" | "scriptType"> & {
		target?: { module: string; id: string };
	})[];
}

function collectComponents(directory: string, entries: readonly string[]): Registration[] {
	const definitions = [...new Bun.Glob("**/*.cjs").scanSync({ cwd: directory })].map(path =>
		"[" + JSON.stringify(path.replaceAll("\\", "/")) + ", function(module, exports, require) {\n" +
		Filesystem.readText(directory + "/" + path) + "\n}]");
	const context = createContext(Object.create(null), {
		codeGeneration: { strings: false, wasm: false }, microtaskMode: "afterEvaluate",
	});
	const nativeTypes = ["Node", ...Object.keys(vectorLengths)];
	for (let i = 0; i < VibeRegistry.count(); i++) {
		const info = VibeRegistry.at(i);
		if (info && assignable(info, "Component")) nativeTypes.push(info.name);
	}
	const json = runInContext(`
		(() => {
			"use strict";
			${decorators}
			const stringify = JSON.stringify;
			const nativeTypes = new Map([[Number, "number"], [String, "string"], [Boolean, "boolean"]]);
			for (const name of ${JSON.stringify(nativeTypes)}) {
				const type = { [name]: class {} }[name];
				Object.defineProperty(globalThis, name, { value: type });
				nativeTypes.set(type, name);
			}
			const definitions = new Map([${definitions.join(",")}]);
			const loaded = new Map();
			const registrations = new Map();
			let activeModule;
			const sdk = scriptDecorators((type, component) => {
				if (registrations.has(type)) throw new Error(${JSON.stringify(t("componentRegisteredTwice") + " ")} + component.className);
				registrations.set(type, { ...component, module: activeModule });
			}, ${JSON.stringify({
				componentLabelRequired: t("componentLabelRequired"),
				invalidPropertyType: t("invalidPropertyType"),
				invalidPropertyOptions: t("invalidPropertyOptions"),
				propertyMustBePublic: t("propertyMustBePublic"),
				propertyLabelRequired: t("propertyLabelRequired"),
			})});
			function load(name) {
				if (loaded.has(name)) return loaded.get(name).exports;
				const execute = definitions.get(name);
				if (!execute) throw new Error(${JSON.stringify(t("registrationModuleMissing") + " ")} + name);
				const module = { exports: {} };
				loaded.set(name, module);
				const previous = activeModule;
				activeModule = name;
				try {
					execute(module, module.exports, specifier => {
						if (specifier === "vibe:script") return sdk;
						if (!specifier.startsWith("./") && !specifier.startsWith("../"))
							throw new Error(${JSON.stringify(t("registrationExternalModule") + " ")} + specifier);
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
				if (exportName === undefined) throw new Error(${JSON.stringify(t("registrationExportRequired") + " ")} + component.className);
				const properties = component.properties.map(({ type, ...field }) => {
					const native = nativeTypes.get(type);
					if (native) return { ...field, type: native };
					const target = registrations.get(type);
					if (!target)
						throw new Error(${JSON.stringify(t("invalidPropertyType"))} + " " + component.className + "." + field.name);
					return { ...field, type: target.className, target: { module: target.module, id: target.id } };
				});
				return { ...component, exportName, properties };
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
		throw new Error(t("scriptBuildDirectoryUnavailable"));
	const directory = mkdtempSync(cache + "/build-").replaceAll("\\", "/");
	try {
		buildProjectScripts(root, directory);
		const manifest = readJson(directory + "/.vite/manifest.json");
		if (!isRecord(manifest)) throw new Error(t("viteBuildManifestMissing"));
		const entries = new Map<string, string>();
		for (const { path, guid } of scripts) {
			const entry = manifest[path];
			if (!guid || !isRecord(entry) || entry.isEntry !== true || typeof entry.file !== "string" || entries.has(entry.file))
				throw new Error(t("couldNotAssociateTheScriptBuildEntry") + " " + path);
			entries.set(entry.file, guid);
		}
		const registrations = collectComponents(directory, [...entries.keys()]);
		function property({ target, ...field }: Registration["properties"][number]): ScriptProperty {
			if (target) {
				const guid = entries.get(target.module);
				if (!guid) throw new Error(t("scriptExportRequired") + " " + field.type);
				return { ...field, kind: "script", scriptType: { script: `uid://${guid}`, component: target.id } };
			}
			if (isValueType(field.type)) return { ...field, kind: "value",
				default: matchesScriptValue(field.type, field.default) ? field.default : undefined };
			return { ...field, kind: "native", default: undefined };
		}

		const components = Object.create(null);
		for (const { module, id, properties, ...data } of registrations) {
			const guid = entries.get(module);
			if (!guid) throw new Error(t("scriptExportRequired") + " " + data.className);
			const uuid = componentUuid(guid, id);
			if (Object.hasOwn(components, uuid)) throw new Error(t("duplicateScriptComponentId") + " " + id);
			components[uuid] = {
				script: "uid://" + guid, entry: "./" + directory.slice(cache.length + 1) + "/" + module, componentId: id, ...data, properties: properties.map(property),
			};
		}
		if (!writeText(index, scriptIndexPrefix + JSON.stringify(components, null, 2) + ";\n"))
			throw new Error(t("couldNotWriteTheScriptComponentIndex"));
	} catch (error) {
		rmSync(directory, { recursive: true, force: true });
		throw error;
	}
}
