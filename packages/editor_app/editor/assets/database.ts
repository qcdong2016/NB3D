import { textureSettings, type TextureSettings } from "../../../core/editor/assets/texture-settings";
import { nativeAssetType, type NativeAsset } from "./native-assets";
import { t } from "../i18n";
import { text } from "../text";
import { linkModelSubassets } from "../../../core/editor/assets/model";
import { modelSubassets, modelTexturePath, type IndexedModelSubasset } from "../../../core/editor/assets/model-info";
import { join } from "node:path";
import { copyAssetDependencies } from "./copy-dependencies";
import { assetReference, parseAssetReference, subassetReference, type AssetReference } from "./reference";
import { writeFileSync } from "node:fs";
import { basename, isRecord, parentPath, readJson, writeJson } from "./files";
import { assetResource, importAsset, importDependencies, importerFor, isProjectImportInput, type ImportContext, type ImportInfo, type ResourceResult } from "./importers";
import { editorAsset } from "../runtime/paths";
import { ensureMeta, ensureSubassetGuids, internalAssetGuid, subassetUuids, type SubassetMeta } from "./meta";
import { standardMaterial, isMaterialPath, readMaterial, type MaterialData } from "../../../core/editor/assets/materials";
import { scriptArtifacts } from "../scripts/import";
import { readScriptIndex, scriptIndexKey, updateScriptIndex } from "../scripts/index";
import { ScriptReflection } from "../scripts/reflection";
import { isScriptInput, scriptConfigFiles } from "../scripts/project";
import { logEditor, setConsoleOpen } from "../workspace/console-log";
import { assignable } from "../inspector/reflected-fields";
import { scriptTemplate } from "../scripts/template";

export interface AssetEntry {
	path: string;
	directory: boolean;
	importer: string;
	guid?: string;
	error?: string;
	artifact?: string;
	imported?: ImportInfo;
	texture?: TextureSettings;
	nativeAsset?: NativeAsset;
	nativeHash?: string;
	material?: MaterialData;
	materialHash?: string;
	subassets?: readonly IndexedModelSubasset[];
	subassetMeta?: SubassetMeta;
}

type Source = { path: string; source: string; directory: boolean; internal: boolean };

const assetsDirectory = "Assets";
const internalDirectory = "Internal";
export const assetDirectories = [assetsDirectory, internalDirectory] as const;

export function internalAssetPath(path: string) {
	if (!path.startsWith(internalDirectory + "/") ||
		path.split("/").some(part => !part || part.startsWith(".") || /[\\:\x00-\x1f]/.test(part))) return;
	return editorAsset(path);
}

const isHidden = (name: string) => name.startsWith(".") || name.endsWith(".meta") || name.includes(".meta.tmp-");

export function errorMessage(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}

export class AssetDatabase {
	private entries = new Map<string, AssetEntry>();
	private pathsByGuid = new Map<string, string>();
	private subassetsByGuid = new Map<string, IndexedModelSubasset>();
	private scriptReflection?: ScriptReflection;
	private scriptReflectionFailed = false;

	get scriptsReady() { return !this.scriptReflectionFailed; }

	private sharedSources: Source[] = [];
	private sharedResources = new Map<string, Resource>();

	constructor(private readonly root: string, private readonly shared?: AssetDatabase) {}

	initializeShared() {
		this.refresh();
		for (const entry of this.entries.values()) {
			const info = entry.imported;
			const pass = info?.kind === "shader" ? info.pass : undefined;
			if (entry.error) throw new Error(entry.path + " · " + entry.error);
			if (!pass && !entry.material) continue;
			const result = this.loadResource(assetReference(entry), pass ? "PassShader" : "StandardMaterial");
			if (!result.value || result.error) throw new Error(entry.path + " · " + (result.error || t(text.assetImportFailed)));
			if (result.value instanceof PassShader && pass) {
				const kind = MaterialKind[pass as keyof typeof MaterialKind];
				if (typeof kind !== "number") throw new Error(entry.path + " · " + pass);
				app.setPassShader(kind, result.value);
			}
		}
		const standard = this.loadResource(standardMaterial, "StandardMaterial").value;
		if (!(standard instanceof StandardMaterial) || !standard.getShader()) throw new Error(t(text.loadMaterialFailed));
		app.setDefaultMaterial(standard);
	}

	assets(): readonly AssetEntry[] {
		return [...this.entries.values()];
	}

	metadataChanged(path: string) {
		const entry = this.entries.get(path);
		if (!entry) return false;
		const value = readJson(this.root + "/" + path + ".meta");
		return !isRecord(value) || value.version !== 1 || value.guid !== entry.guid || value.importer !== entry.importer ||
			(entry.texture && JSON.stringify(textureSettings(value)) !== JSON.stringify(entry.texture)) ||
			JSON.stringify(value.subassets) !== JSON.stringify(entry.subassetMeta);
	}

	assetPath(reference: AssetReference) {
		const parsed = parseAssetReference(reference);
		if (!parsed) return "";
		const path = parsed.kind === "uid" ? this.pathsByGuid.get(parsed.uid) : parsed.path;
		const entry = path && this.entries.get(path);
		if (!entry || entry.directory) return "";
		if (parsed.kind === "uid" && entry.guid !== parsed.uid && !this.subassetsByGuid.has(parsed.uid)) return "";
		return entry.path;
	}

	entry(reference: AssetReference) {
		return this.entries.get(this.assetPath(reference));
	}

	modelSubasset(reference: AssetReference) {
		const parsed = parseAssetReference(reference);
		return parsed?.kind === "uid" ? this.subassetsByGuid.get(parsed.uid) : undefined;
	}

	entryAtPath(path: string) {
		return this.entries.get(path);
	}

	modelArtifact(reference: AssetReference) {
		const entry = this.entry(reference);
		return entry?.imported?.kind === "model" ? entry.artifact : undefined;
	}

	resource(reference: AssetReference) {
		const entry = this.entry(reference);
		return entry && assetResource(entry, reference, this.modelSubasset(reference), this);
	}

	loadResource(reference: AssetReference, type: string): ResourceResult {
		const path = this.assetPath(reference);
		if (this.shared && path.startsWith(internalDirectory + "/")) return this.shared.loadResource(reference, type);
		const resource = this.resource(reference);
		if (!resource || !assignable(VibeRegistry.find(resource.type.name), type)) return {};
		try {
			const key = this.modelSubasset(reference)?.guid ?? path;
			const cached = this.sharedResources.get(key);
			if (cached) return { value: cached };
			const result = resource.load();
			if (!this.shared && result.value instanceof resource.type && !result.error) this.sharedResources.set(key, result.value);
			return result.value && !(result.value instanceof resource.type) ? {} : result;
		} catch (error) {
			return { error: errorMessage(error) };
		}
	}

	sourceReference(path: string) {
		const prefix = this.root + "/";
		const entry = this.entries.get(path.startsWith(prefix) ? path.slice(prefix.length) : path) ??
			[...this.entries.values()].find(entry => entry.artifact === path);
		return entry && !entry.directory ? assetReference(entry) : undefined;
	}

	documentPath(relative: string) {
		const name = basename(relative);
		if (!name || isHidden(name) || /[\\:\x00-\x1f]/.test(name))
			throw new Error(t(text.invalidDocumentName));
		return this.resolveFolder(parentPath(relative)) + "/" + name;
	}

	registerDocument(relative: string) {
		const guid = ensureMeta(this.documentPath(relative), "DefaultImporter", this.pathsByGuid);
		this.entries.set(relative, { path: relative, directory: false, importer: "DefaultImporter", guid });
		this.pathsByGuid.set(guid, relative);
	}

	texture(guid: AssetReference) {
		const { value } = this.loadResource(guid, "Texture2D");
		return value instanceof Texture2D ? value : undefined;
	}

	textureArtifact(guid: AssetReference) {
		const entry = this.entry(guid);
		const resource = this.modelSubasset(guid);
		if (resource) return resource.kind === "texture" && entry?.imported?.kind === "model" &&
			entry.imported.textures[resource.index] && entry.artifact ? modelTexturePath(entry.artifact, resource.index) : undefined;
		return entry?.imported?.kind === "texture" ? entry.artifact : undefined;
	}

	textureReference(path: string) {
		const direct = this.entries.get(path);
		if (direct?.imported?.kind === "texture") return assetReference(direct);
		for (const entry of this.entries.values()) {
			if (entry.imported?.kind === "texture" && (entry.artifact === path || this.root + "/" + entry.path === path))
				return assetReference(entry);
			if (!entry.artifact || !path.startsWith(entry.artifact + ".texture-")) continue;
			const texture = entry.subassets?.find(item => item.kind === "texture" && path === `${entry.artifact}.texture-${item.index}.ktx2`);
			if (texture) return subassetReference(texture);
		}
	}

	mesh(path: string) {
		const entry = this.entries.get(path);
		if (!entry) return;
		const { value } = this.loadResource(assetReference(entry), "Mesh");
		return value instanceof Mesh ? value : undefined;
	}

	createNativeAsset(relative: string, initial?: NativeAsset) {
		const type = nativeAssetType(relative);
		if (!type) throw new Error(t(text.invalidDocumentName));
		const path = this.documentPath(relative);
		if (Filesystem.pathKind(path) !== "missing" || Filesystem.pathKind(path + ".meta") !== "missing")
			throw new Error(t(text.fileOrMetaExists) + " " + relative);
		const nativeAsset = initial ?? new type.resource();
		if (!(nativeAsset instanceof type.resource)) throw new Error(t(text.invalidDocumentName));
		if (!nativeAsset.save(path)) throw new Error(t(text.couldNotSaveDocument) + " " + relative);
		try {
			const guid = ensureMeta(path, type.importer, this.pathsByGuid);
			this.entries.set(relative, { path: relative, directory: false, importer: type.importer, guid,
				nativeAsset, nativeHash: Filesystem.contentHash(path) });
			this.pathsByGuid.set(guid, relative);
			return assetReference({ guid, path: relative });
		} catch (error) {
			Filesystem.remove(path);
			throw error;
		}
	}

	saveNativeAsset(reference: AssetReference, value: NativeAsset, hash: string) {
		const entry = this.entry(reference);
		const type = entry && nativeAssetType(entry.path);
		if (!entry || !type || !hash || entry.nativeHash !== hash ||
			Filesystem.contentHash(this.documentPath(entry.path)) !== hash)
			throw new Error(t(text.theDocumentHasChangedOnDisk) + " " + (entry?.path ?? reference));
		if (!(value instanceof type.resource)) throw new Error(t(text.invalidDocumentName));
		const path = this.documentPath(entry.path);
		if (!value.save(path)) throw new Error(t(text.couldNotSaveDocument) + " " + entry.path);
		const nativeHash = Filesystem.contentHash(path);
		this.entries.set(entry.path, { ...entry, nativeAsset: value, nativeHash });
		return nativeHash;
	}

	createMaterial(relative: string) {
		if (!isMaterialPath(relative)) throw new Error(t(text.expectedAMaterialFile));
		const path = this.documentPath(relative);
		if (Filesystem.pathKind(path) !== "missing" || Filesystem.pathKind(path + ".meta") !== "missing")
			throw new Error(t(text.fileOrMetaExists) + " " + relative);
		const template = this.entry(standardMaterial);
		if (!template?.material) throw new Error(template?.error || t(text.loadMaterialFailed));
		const material = readMaterial(template.material);
		if (!writeJson(path, material)) throw new Error(t(text.couldNotCreateMaterial) + " " + relative);
		try {
			const guid = ensureMeta(path, "MaterialImporter", this.pathsByGuid);
			const entry = { path: relative, directory: false, importer: "MaterialImporter", guid,
				material, materialHash: Filesystem.contentHash(path) };
			this.entries.set(relative, entry);
			this.pathsByGuid.set(guid, relative);
			return guid;
		} catch (error) {
			Filesystem.remove(path);
			throw error;
		}
	}

	saveTextureSettings(reference: AssetReference, settings: TextureSettings) {
		const entry = this.entry(reference);
		if (!entry?.texture || internalAssetPath(entry.path)) throw new Error(t(text.builtInAssetReadOnly));
		const path = this.root + "/" + entry.path + ".meta";
		const meta = readJson(path);
		if (!isRecord(meta) || this.metadataChanged(entry.path) || !writeJson(path, { ...meta, texture: settings }))
			throw new Error(t(text.couldNotWriteMeta));
		this.refreshFiles([entry.path]);
	}

	saveMaterial(reference: AssetReference, data: MaterialData) {
		const entry = this.entry(reference);
		if (!entry?.material || internalAssetPath(entry.path)) throw new Error(t(text.materialCannotBeEdited) + " " + reference);
		const path = this.documentPath(entry.path);
		if (Filesystem.pathKind(path) !== "file" || Filesystem.contentHash(path) !== entry.materialHash)
			throw new Error(t(text.materialChangedOnDisk));
		const material = readMaterial(data);
		if (!writeJson(path, material)) throw new Error(t(text.couldNotSaveMaterial) + " " + entry.path);
		this.entries.set(entry.path, { ...entry, material, materialHash: Filesystem.contentHash(path) });
	}

	private collect() {
		const entries: Source[] = [];
		const path = this.shared ? assetsDirectory : internalDirectory;
		const source = this.shared ? this.root + "/" + path : editorAsset(path);
		if (Filesystem.pathKind(source) !== "directory") return entries;
		const pending: Source[] = [{ path, source, directory: true, internal: !this.shared }];
		for (let folder = pending.pop(); folder; folder = pending.pop()) {
			for (const source of Filesystem.list(folder.source)) {
				const name = basename(source);
				if (isHidden(name)) continue;
				const kind = Filesystem.pathKind(source);
				if (kind !== "file" && kind !== "directory") continue;
				const entry = { path: folder.path + "/" + name, source, directory: kind === "directory", internal: folder.internal };
				entries.push(entry);
				if (entry.directory) pending.push(entry);
			}
		}
		return entries;
	}

	private importDependencies = new Set<string>();

	private validateCache() {
		for (const directory of ["Library", "Library/Imported"]) {
			const kind = Filesystem.pathKind(this.root + "/" + directory);
			if (kind !== "directory" && kind !== "missing")
				throw new Error(t(text.importCacheDirectoryUnavailable) + " " + directory);
		}
	}

	private indexSource(file: Source, paths: Map<string, string>) {
		const importer = file.directory ? undefined : importerFor(file.path);
		const material = !file.directory && isMaterialPath(file.path);
		const name = importer?.name ?? (!file.directory ? nativeAssetType(file.path)?.importer : undefined) ?? (material ? "MaterialImporter" : file.directory ? "FolderImporter" : "DefaultImporter");
		const entry: AssetEntry = { path: file.path, directory: file.directory, importer: name };
		try {
			const guid = file.internal ? internalAssetGuid(file.path, file.source) : ensureMeta(file.source, name, paths);
			if (paths.has(guid)) throw new Error(t(text.builtInAssetGuidConflict));
			entry.guid = guid;
			paths.set(guid, file.path);
		} catch (error) {
			entry.error = errorMessage(error);
		}
		return entry;
	}

	private importSource(file: Source, entry: AssetEntry, context: ImportContext, index: {
		paths: Map<string, string>;
		subassets: Map<string, IndexedModelSubasset>;
		dependencies: Set<string>;
	}) {
		const guid = entry.guid;
		if (file.directory || !guid) return;
		const importer = importerFor(file.path);
		try {
			if (importer) {
				const inputs = importDependencies(importer, file.source);
				for (const input of inputs) index.dependencies.add(join(parentPath(file.path), input).replaceAll("\\", "/"));
				if (importer.name === "TextureImporter") {
					entry.texture = textureSettings(readJson(file.source + ".meta"));
					context = { ...context, texture: entry.texture };
				}
				const result = importAsset(importer, file.source, this.root + "/Library/Imported/" + guid, context, guid, inputs);
				const fileName = basename(file.path);
				const name = fileName.slice(0, fileName.lastIndexOf("."));
				const model = result.imported.kind === "model" ? result.imported : importer.model?.(result.imported, name);
				if (model) {
					const items = modelSubassets(model, name, result.artifact);
					const { metadata, indexed } = ensureSubassetGuids(file.source, items, index.paths);
					entry.subassetMeta = metadata;
					entry.subassets = linkModelSubassets(model, indexed);
					for (const id of subassetUuids(metadata)) index.paths.set(id, file.path);
					for (const child of entry.subassets) index.subassets.set(child.guid, child);
				}
				Object.assign(entry, result);
			}
			const type = nativeAssetType(file.path);
			if (type) {
				entry.nativeHash = Filesystem.contentHash(file.source);
				const asset = new type.resource();
				if (!asset.load(file.source)) throw new Error(t(text.couldNotReadDocument) + " " + file.path);
				entry.nativeAsset = asset;
			}
			if (isMaterialPath(file.path)) {
				entry.materialHash = Filesystem.contentHash(file.source);
				entry.material = readMaterial(readJson(file.source));
			}
		} catch (error) {
			if (entry.importer !== "ScriptImporter" || !this.scriptReflectionFailed) entry.error = errorMessage(error);
		}
	}

	private reflectScripts(sources: Source[], entries: Map<string, AssetEntry>) {
		const previous = readScriptIndex(this.root);
		this.scriptReflectionFailed = false;
		const inputs = sources.filter(file => isScriptInput(file.path)).map(file => {
			const entry = entries.get(file.path);
			return { path: file.path, hash: Filesystem.contentHash(file.source),
				guid: entry?.importer === "ScriptImporter" ? entry.guid : undefined };
		});
		const typescript = inputs.filter(file => /\.[cm]?tsx?$/i.test(file.path));
		if (!typescript.length && !previous) return;
		const config = JSON.stringify(scriptConfigFiles.map(file => Filesystem.contentHash(this.root + "/" + file)));
		const key = scriptIndexKey(config, inputs);
		if (previous?.key === key) return previous;
		try {
			this.scriptReflection ??= new ScriptReflection(this.root);
			return updateScriptIndex(this.root, typescript, key, this.scriptReflection);
		} catch (error) {
			this.scriptReflectionFailed = true;
			logEditor("error", t(text.scriptReflection), errorMessage(error));
			setConsoleOpen(true);
			return previous;
		}
	}

	refresh() {
		this.validateCache();
		const files = this.collect().sort((a, b) =>
			Number(this.entries.has(b.path)) - Number(this.entries.has(a.path)) || a.path.localeCompare(b.path));
		const entries = new Map(this.shared?.entries);
		const paths = new Map(this.shared?.pathsByGuid);
		const sources = files.filter(file => !file.directory).sort((a, b) => a.path.localeCompare(b.path));
		if (!this.shared) this.sharedSources = sources;
		for (const file of files) entries.set(file.path, this.indexSource(file, paths));
		const scriptIndex = this.shared ? this.reflectScripts(sources, entries) : undefined;
		const context = {
			sources: this.shared ? [...sources, ...this.shared.sharedSources] : sources,
			scriptArtifact: scriptArtifacts(this.root, scriptIndex),
		};
		const index = { paths, subassets: new Map(this.shared?.subassetsByGuid), dependencies: new Set<string>() };
		for (const file of files) this.importSource(file, entries.get(file.path)!, context, index);
		this.importDependencies = index.dependencies;
		this.subassetsByGuid = index.subassets;
		this.entries = entries;
		this.pathsByGuid = paths;
	}

	canRefreshFiles(paths: readonly string[]) {
		for (const path of paths) {
			if (!path.startsWith(assetsDirectory + "/") || this.entries.get(path)?.directory ||
				isProjectImportInput(path) || isScriptInput(path) || importerFor(path)?.dependencies || this.importDependencies.has(path))
				return false;
			const kind = Filesystem.pathKind(this.root + "/" + path);
			if (kind !== "file" && kind !== "missing") return false;
			for (let folder = parentPath(path); folder !== assetsDirectory; folder = parentPath(folder)) {
				if (!this.entries.get(folder)?.directory) return false;
			}
			try { this.resolveFolder(parentPath(path)); }
			catch { return false; }
		}
		return true;
	}

	refreshFiles(paths: readonly string[]) {
		if (paths.some(path => isScriptInput(path) || isProjectImportInput(path) || importerFor(path)?.dependencies || this.importDependencies.has(path))) return this.refresh();
		this.validateCache();
		const ordered = [...paths].sort((a, b) =>
			Number(this.entries.has(b)) - Number(this.entries.has(a)) || a.localeCompare(b));
		// Release removed paths first so a file moved with its sidecar keeps its GUID.
		for (const path of ordered) {
			this.removeIndexedGuids(this.entries.get(path));
		}
		const context = { sources: [], scriptArtifact: scriptArtifacts(this.root) };
		for (const path of ordered) {
			const source = this.root + "/" + path;
			if (Filesystem.pathKind(source) !== "file") this.entries.delete(path);
			else {
				const file = { path, source, directory: false, internal: false };
				const entry = this.indexSource(file, this.pathsByGuid);
				this.importSource(file, entry, context, {
					paths: this.pathsByGuid, subassets: this.subassetsByGuid, dependencies: this.importDependencies,
				});
				this.entries.set(path, entry);
			}
		}
	}

	private removeIndexedGuids(entry: AssetEntry | undefined) {
		if (entry?.guid) this.pathsByGuid.delete(entry.guid);
		for (const guid of subassetUuids(entry?.subassetMeta)) {
			this.pathsByGuid.delete(guid);
			this.subassetsByGuid.delete(guid);
		}
	}

	private resolveFolder(relative: string) {
		const parts = relative.split("/");
		if (parts[0] !== assetsDirectory || parts.some(part => !part || isHidden(part) || part.includes("\\") || part.includes(":")))
			throw new Error(t(text.selectAnExistingFolderInAssets));
		let folder = this.root;
		for (const part of parts) {
			folder += "/" + part;
			if (Filesystem.pathKind(folder) !== "directory")
				throw new Error(t(text.selectAnExistingFolderInAssets));
		}
		return folder;
	}

	importResource(path: string, destination: string) {
		const source = Filesystem.absolutePath(path);
		const name = basename(source);
		const importer = importerFor(name);
		if (Filesystem.pathKind(source) !== "file" || !importer || isHidden(name))
			throw new Error(t(text.selectAPngBmpObjSlangWavOggOrTsFile));
		const target = this.resolveFolder(destination) + "/" + name;
		const relative = destination + "/" + name;
		const copied = source !== target;
		if (!copied) return this.importNewResource(relative, target, false);
		if (Filesystem.pathKind(target) !== "missing" || Filesystem.pathKind(target + ".meta") !== "missing")
			throw new Error(t(text.destinationAssetOrMetaFileExists));
		const dependencies = importDependencies(importer, source);
		const rollback = dependencies.length ? copyAssetDependencies(source, target, dependencies) : undefined;
		try {
			if (!Filesystem.copyFile(source, target)) throw new Error(t(text.couldNotCopyAsset));
			return this.importNewResource(relative, target, true);
		} catch (error) {
			rollback?.();
			if (rollback) this.refresh();
			throw error;
		}
	}

	createScript(relative: string) {
		const target = this.documentPath(relative);
		const code = scriptTemplate(basename(relative));
		if (Filesystem.pathKind(target) !== "missing" || Filesystem.pathKind(target + ".meta") !== "missing")
			throw new Error(t(text.destinationAssetOrMetaFileExists));
		writeFileSync(target, code, { flag: "wx" });
		return this.importNewResource(relative, target, true);
	}

	private importNewResource(relative: string, target: string, removeOnFailure: boolean) {
		try {
			this.refresh();
			const entry = this.entries.get(relative);
			if (!entry?.imported && !(entry?.importer === "ScriptImporter" && entry.guid))
				throw new Error(entry?.error ?? t(text.assetImportFailed));
			return relative;
		} catch (error) {
			if (removeOnFailure) {
				Filesystem.remove(target);
				Filesystem.remove(target + ".meta");
				this.removeIndexedGuids(this.entries.get(relative));
				this.entries.delete(relative);
			}
			throw error;
		}
	}

	createFolder(relative: string) {
		const name = basename(relative);
		if (!name || isHidden(name) || name.includes("\\") || name.includes(":"))
			throw new Error(t(text.invalidFolderName));
		const path = this.resolveFolder(parentPath(relative)) + "/" + name;
		if (!Filesystem.createDirectory(path)) throw new Error(t(text.createFolderFailed));
		this.refresh();
	}
}
