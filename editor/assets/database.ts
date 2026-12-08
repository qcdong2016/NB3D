import { basename, parentPath } from "./files";
import { importAsset, importerFor, type TextureInfo } from "./importers";
import { ensureMeta } from "./meta";

export interface AssetEntry {
	path: string;
	directory: boolean;
	importer: string;
	guid?: string;
	error?: string;
	artifact?: string;
	imported?: TextureInfo;
}

const assetsDirectory = "Assets";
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

	assetPath(guid: string) {
		return this.pathsByGuid.get(guid) ?? "";
	}

	texture(guid: string) {
		const path = this.entries.get(this.assetPath(guid))?.artifact;
		return path ? ResourceCache.load(Texture2D, path) : undefined;
	}

	private collect() {
		const pending = [assetsDirectory];
		const entries: { path: string; directory: boolean }[] = [];
		for (let path = pending.pop(); path; path = pending.pop()) {
			for (const item of Filesystem.list(this.root + "/" + path)) {
				const name = basename(item);
				if (isHidden(name)) continue;
				const relative = path + "/" + name;
				const kind = Filesystem.pathKind(this.root + "/" + relative);
				if (kind !== "file" && kind !== "directory") continue;
				const directory = kind === "directory";
				entries.push({ path: relative, directory });
				if (directory) pending.push(relative);
			}
		}
		return entries;
	}

	refresh() {
		if (Filesystem.pathKind(this.root + "/" + assetsDirectory) !== "directory")
			throw new Error("项目缺少 Assets 目录");
		for (const directory of ["Library", "Library/Imported"]) {
			const kind = Filesystem.pathKind(this.root + "/" + directory);
			if (kind !== "directory" && kind !== "missing")
				throw new Error("导入缓存目录不可用: " + directory);
		}
		const files = this.collect().sort((a, b) =>
			Number(this.entries.has(b.path)) - Number(this.entries.has(a.path)) || a.path.localeCompare(b.path));
		const entries = new Map<string, AssetEntry>();
		const paths = new Map<string, string>();
		for (const file of files) {
			const importer = file.directory ? undefined : importerFor(file.path);
			const name = importer?.name ?? (file.directory ? "FolderImporter" : "DefaultImporter");
			const entry: AssetEntry = { ...file, importer: name };
			entries.set(file.path, entry);
			try {
				const source = this.root + "/" + file.path;
				const guid = ensureMeta(source, name, paths);
				entry.guid = guid;
				paths.set(guid, file.path);
				if (importer) Object.assign(entry, importAsset(importer, source, this.root + "/Library/Imported/" + guid));
			} catch (error) {
				entry.error = errorMessage(error);
			}
		}
		this.entries = entries;
		this.pathsByGuid = paths;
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

	importTexture(path: string, destination: string) {
		const source = Filesystem.absolutePath(path);
		const name = basename(source);
		if (Filesystem.pathKind(source) !== "file" || !importerFor(name) || isHidden(name))
			throw new Error("请选择 PNG 或 BMP 贴图文件");
		const target = this.resolveFolder(destination) + "/" + name;
		const relative = destination + "/" + name;
		const inPlace = source === target;
		if (!inPlace) {
			if (Filesystem.pathKind(target) !== "missing" || Filesystem.pathKind(target + ".meta") !== "missing")
				throw new Error("目标已有同名资源或 .meta 文件");
			if (!Filesystem.copyFile(source, target)) throw new Error("无法复制贴图");
		}
		try {
			this.refresh();
			const entry = this.entries.get(relative);
			if (!entry?.imported) throw new Error(entry?.error ?? "贴图导入失败");
			return relative;
		} catch (error) {
			if (!inPlace) {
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
