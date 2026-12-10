import { writeFileSync } from "node:fs";
import { basename, isRecord, parentPath, readJson, writeJson } from "./files";
import { importAsset, importerFor, type ImportContext, type ImportInfo } from "./importers";
import { isShaderSource, shaderSources } from "./slang";
import { editorAsset } from "../runtime/paths";
import { ensureMeta, internalAssetGuid } from "./meta";
import { defaultMaterial, isMaterialPath, readMaterial, type MaterialData } from "./materials";
import { isScriptDependency } from "../scripts/import";
import { scriptTemplate } from "../scripts/template";

export interface AssetEntry {
	path: string;
	directory: boolean;
	importer: string;
	guid?: string;
	error?: string;
	artifact?: string;
	imported?: ImportInfo;
	material?: MaterialData;
	materialHash?: string;
}

type Source = { path: string; source: string; directory: boolean; internal: boolean };

const assetsDirectory = "Assets";
const internalDirectory = "Internal";
export const assetDirectories = [assetsDirectory, internalDirectory] as const;
const isHidden = (name: string) => name.startsWith(".") || name.endsWith(".meta") || name.includes(".meta.tmp-");

export function errorMessage(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}

export class AssetDatabase {
	private entries = new Map<string, AssetEntry>();
	private pathsByGuid = new Map<string, string>();

	constructor(private readonly root: string) {}

	assets(): readonly AssetEntry[] {
		return [...this.entries.values()];
	}

	metadataChanged(path: string) {
		const entry = this.entries.get(path);
		if (!entry) return false;
		const value = readJson(this.root + "/" + path + ".meta");
		return !isRecord(value) || value.version !== 1 || value.guid !== entry.guid || value.importer !== entry.importer;
	}

	assetPath(guid: string) {
		return this.pathsByGuid.get(guid) ?? "";
	}

	assetGuid(path: string) {
		return this.entries.get(path)?.guid;
	}

	entry(guid: string) {
		return this.entries.get(this.assetPath(guid));
	}

	documentPath(relative: string) {
		const name = basename(relative);
		if (!name || isHidden(name) || /[\\:\x00-\x1f]/.test(name))
			throw new Error("无效的文档名称");
		return this.resolveFolder(parentPath(relative)) + "/" + name;
	}

	registerDocument(relative: string) {
		const guid = ensureMeta(this.documentPath(relative), "DefaultImporter", this.pathsByGuid);
		this.entries.set(relative, { path: relative, directory: false, importer: "DefaultImporter", guid });
		this.pathsByGuid.set(guid, relative);
	}

	texture(guid: string) {
		const artifact = this.textureArtifact(guid);
		return artifact ? ResourceCache.load(Texture2D, artifact) : undefined;
	}

	textureArtifact(guid: string) {
		const entry = this.entry(guid);
		return entry?.imported?.kind === "texture" ? entry.artifact : undefined;
	}

	audioArtifact(guid: string) {
		const entry = this.entry(guid);
		return entry?.imported?.kind === "audio" ? entry.artifact : undefined;
	}

	textureReference(path: string) {
		const direct = this.entries.get(path);
		if (direct?.imported?.kind === "texture") return direct.guid;
		for (const entry of this.entries.values()) {
			if (entry.imported?.kind === "texture" && (entry.artifact === path || this.root + "/" + entry.path === path))
				return entry.guid;
		}
	}

	mesh(path: string) {
		const entry = this.entries.get(path);
		return entry?.imported?.kind === "mesh" && entry.artifact && entry.guid
			? Mesh.loadImported(entry.guid, entry.artifact) : undefined;
	}

	createMaterial(relative: string) {
		if (!isMaterialPath(relative)) throw new Error("文件扩展名应为 .material");
		const path = this.documentPath(relative);
		if (Filesystem.pathKind(path) !== "missing" || Filesystem.pathKind(path + ".meta") !== "missing")
			throw new Error("已有同名文件或 .meta " + relative);
		const material = defaultMaterial();
		if (!writeJson(path, material)) throw new Error("无法创建材质 " + relative);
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

	saveMaterial(guid: string, data: MaterialData) {
		const entry = this.entry(guid);
		if (!entry?.material) throw new Error("材质不可编辑 " + guid);
		const path = this.documentPath(entry.path);
		if (Filesystem.pathKind(path) !== "file" || Filesystem.contentHash(path) !== entry.materialHash)
			throw new Error("材质已在磁盘上更改，请刷新资源库");
		const material = readMaterial(data);
		if (!writeJson(path, material)) throw new Error("无法保存材质 " + entry.path);
		this.entries.set(entry.path, { ...entry, material, materialHash: Filesystem.contentHash(path) });
	}

	private collect() {
		const entries: Source[] = [];
		const assets = this.root + "/" + assetsDirectory;
		const pending: Source[] = Filesystem.pathKind(assets) === "directory" ? [{
			path: assetsDirectory, source: this.root + "/" + assetsDirectory, directory: true, internal: false,
		}] : [];
		const bundled = editorAsset("models");
		if (Filesystem.pathKind(bundled) === "directory") {
			const models = { path: internalDirectory + "/Models", source: bundled, directory: true, internal: true };
			entries.push(models);
			pending.push(models);
		}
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

	private validateCache() {
		for (const directory of ["Library", "Library/Imported"]) {
			const kind = Filesystem.pathKind(this.root + "/" + directory);
			if (kind !== "directory" && kind !== "missing")
				throw new Error("导入缓存目录不可用: " + directory);
		}
	}

	private indexSource(file: Source, paths: Map<string, string>, context: ImportContext) {
		const importer = file.directory ? undefined : importerFor(file.path);
		const material = !file.directory && isMaterialPath(file.path);
		const name = importer?.name ?? (material ? "MaterialImporter" : file.directory ? "FolderImporter" : "DefaultImporter");
		const entry: AssetEntry = { path: file.path, directory: file.directory, importer: name };
		try {
			const guid = file.internal ? internalAssetGuid(file.path) : ensureMeta(file.source, name, paths);
			if (paths.has(guid)) throw new Error("内置资源 GUID 冲突");
			entry.guid = guid;
			paths.set(guid, file.path);
			if (importer) Object.assign(entry, importAsset(importer, file.source, this.root + "/Library/Imported/" + guid, context));
			if (material) {
				entry.materialHash = Filesystem.contentHash(file.source);
				entry.material = readMaterial(readJson(file.source));
			}
		} catch (error) {
			entry.error = errorMessage(error);
		}
		return entry;
	}

	refresh() {
		this.validateCache();
		const files = this.collect().sort((a, b) =>
			Number(a.internal) - Number(b.internal) ||
			Number(this.entries.has(b.path)) - Number(this.entries.has(a.path)) || a.path.localeCompare(b.path));
		const entries = new Map<string, AssetEntry>();
		const paths = new Map<string, string>();
		const sources = files.filter(file => !file.internal && !file.directory).sort((a, b) => a.path.localeCompare(b.path));
		let scriptFingerprint: string | undefined;
		const context = {
			projectRoot: this.root,
			shaders: shaderSources(sources.filter(file => isShaderSource(file.path))),
			scriptFingerprint: () => scriptFingerprint ??= Bun.SHA256.hash(JSON.stringify([Bun.version, Filesystem.contentHash(this.root + "/tsconfig.json"), sources
				.filter(file => isScriptDependency(file.path))
				.map(file => [file.path, Filesystem.contentHash(file.source)])]), "hex"),
		};
		for (const file of files) entries.set(file.path, this.indexSource(file, paths, context));
		this.entries = entries;
		this.pathsByGuid = paths;
	}

	canRefreshFiles(paths: readonly string[]) {
		for (const path of paths) {
			if (!path.startsWith(assetsDirectory + "/") || this.entries.get(path)?.directory ||
				isShaderSource(path) || isScriptDependency(path))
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
		if (paths.some(isScriptDependency)) return this.refresh();
		this.validateCache();
		const ordered = [...paths].sort((a, b) =>
			Number(this.entries.has(b)) - Number(this.entries.has(a)) || a.localeCompare(b));
		// Release removed paths first so a file moved with its sidecar keeps its GUID.
		for (const path of ordered) {
			const guid = this.entries.get(path)?.guid;
			if (guid) this.pathsByGuid.delete(guid);
		}
		const context = { projectRoot: this.root, shaders: shaderSources([]), scriptFingerprint: () => "" };
		for (const path of ordered) {
			const source = this.root + "/" + path;
			if (Filesystem.pathKind(source) !== "file") this.entries.delete(path);
			else this.entries.set(path, this.indexSource({ path, source, directory: false, internal: false }, this.pathsByGuid, context));
		}
	}

	private resolveFolder(relative: string) {
		const parts = relative.split("/");
		if (parts[0] !== assetsDirectory || parts.some(part => !part || isHidden(part) || part.includes("\\") || part.includes(":")))
			throw new Error("请选择 Assets 下已有的文件夹");
		let folder = this.root;
		for (const part of parts) {
			folder += "/" + part;
			if (Filesystem.pathKind(folder) !== "directory")
				throw new Error("请选择 Assets 下已有的文件夹");
		}
		return folder;
	}

	importResource(path: string, destination: string) {
		const source = Filesystem.absolutePath(path);
		const name = basename(source);
		if (Filesystem.pathKind(source) !== "file" || !importerFor(name) || isHidden(name))
			throw new Error("请选择 PNG、BMP、OBJ、Slang、WAV、OGG 或 TS 文件");
		const target = this.resolveFolder(destination) + "/" + name;
		const relative = destination + "/" + name;
		const copied = source !== target;
		if (copied) {
			if (Filesystem.pathKind(target) !== "missing" || Filesystem.pathKind(target + ".meta") !== "missing")
				throw new Error("目标已有同名资源或 .meta 文件");
			if (!Filesystem.copyFile(source, target)) throw new Error("无法复制资源");
		}
		return this.importNewResource(relative, target, copied);
	}

	createScript(relative: string) {
		const target = this.documentPath(relative);
		const code = scriptTemplate(basename(relative));
		if (Filesystem.pathKind(target) !== "missing" || Filesystem.pathKind(target + ".meta") !== "missing")
			throw new Error("目标已有同名资源或 .meta 文件");
		writeFileSync(target, code, { flag: "wx" });
		return this.importNewResource(relative, target, true);
	}

	private importNewResource(relative: string, target: string, removeOnFailure: boolean) {
		try {
			this.refresh();
			const entry = this.entries.get(relative);
			if (!entry?.imported) throw new Error(entry?.error ?? "资源导入失败");
			return relative;
		} catch (error) {
			if (removeOnFailure) {
				Filesystem.remove(target);
				Filesystem.remove(target + ".meta");
				const guid = this.entries.get(relative)?.guid;
				if (guid) this.pathsByGuid.delete(guid);
				this.entries.delete(relative);
			}
			throw error;
		}
	}

	createFolder(relative: string) {
		const name = basename(relative);
		if (!name || isHidden(name) || name.includes("\\") || name.includes(":"))
			throw new Error("无效的文件夹名称");
		const path = this.resolveFolder(parentPath(relative)) + "/" + name;
		if (!Filesystem.createDirectory(path)) throw new Error("无法创建文件夹或已有同名文件夹");
		this.refresh();
	}
}
