import { assetDirectories, AssetDatabase, errorMessage } from "../assets/database";
import { basename, isRecord, parentPath, readJson, writeJson } from "../assets/files";
import { deserializeDocument, documentSuffix, isDocumentPath, serializeDocument, type DocumentKind } from "../scene/scene-document";
import { SceneReferences, twoSidedMaterial, type SceneAssets } from "../scene/scene-references";
import { alphaModes, type MaterialData } from "../assets/materials";
import { isGuid } from "../assets/meta";
import { changeAsset, type AssetOperation } from "../assets/operations";
import { editorAsset } from "../runtime/paths";

const projectFile = "vibe.project.json";
const scriptProjectFiles = ["tsconfig.json", "vibe-script.d.ts"];
const unmanagedRoot = Filesystem.currentDirectory();

interface OpenProject {
	name: string;
	root: string;
	file: string;
	database: AssetDatabase;
}

let active: OpenProject | undefined;
const registryFile = parentPath(unmanagedRoot) + "/.vibe/projects.json";

function readRoots() {
	const data = readJson(registryFile);
	if (!isRecord(data) || !Array.isArray(data.projects)) return [];
	return data.projects.flatMap(item => isRecord(item) && typeof item.root === "string" ? [item.root] : []);
}

function writeRoots(roots: string[]) {
	const directory = parentPath(registryFile);
	if (Filesystem.pathKind(directory) !== "directory" && !Filesystem.createDirectory(directory, true))
		throw new Error("无法保存项目列表");
	if (!writeJson(registryFile, { version: 1, projects: roots.map(root => ({ root })) }))
		throw new Error("无法保存项目列表");
}

function remember(root: string) {
	writeRoots([root, ...readRoots().filter(item => item !== root)]);
}

function storedName(root: string) {
	const config = readJson(root + "/" + projectFile);
	return isRecord(config) && typeof config.name === "string" && validName(config.name) ? config.name : "";
}

function validName(name: string) {
	return Boolean(name.trim()) && !/[\r\n]/.test(name);
}

function result(run: () => void) {
	try {
		run();
		return "";
	} catch (error) {
		return errorMessage(error);
	}
}

function changeDirectory(root: string) {
	if (!Filesystem.setCurrentDirectory(root)) throw new Error("无法切换项目目录");
	app.clearResourceCache();
}

function open(directory: string) {
	if (!directory) throw new Error("请输入项目目录");
	let root = Filesystem.absolutePath(directory);
	if (!root) throw new Error("无法解析项目目录");
	if (basename(root) === projectFile && Filesystem.pathKind(root) !== "directory") root = parentPath(root);
	const file = root + "/" + projectFile;
	const config = readJson(file);
	if (!isRecord(config) || config.version !== 1 || typeof config.name !== "string" || !validName(config.name))
		throw new Error("缺少有效的 " + projectFile);
	if (Filesystem.pathKind(root + "/" + assetDirectories[0]) !== "directory")
		throw new Error("项目缺少 Assets 目录");
	const database = new AssetDatabase(root);
	database.refresh();
	changeDirectory(root);
	active = { name: config.name, root, file, database };
	try { remember(root); }
	catch (error) {
		active = undefined;
		changeDirectory(unmanagedRoot);
		throw error;
	}
}

function requireProject() {
	if (!active) throw new Error("请先打开项目");
	return active;
}

function documentAssets(database: AssetDatabase): SceneAssets {
	return {
		meshReference(mesh) {
			const path = mesh.assetPath();
			if (isGuid(path)) return path;
			const guid = database.assetGuid(path);
			if (!guid) throw new Error("无法索引网格 " + path);
			return guid;
		},
		loadMesh(reference) {
			return database.mesh(database.assetPath(reference));
		},
		textureReference: path => database.textureReference(path),
		textureArtifact: guid => database.textureArtifact(guid),
		audioArtifact: guid => database.audioArtifact(guid),
		loadMaterial(reference) {
			if (reference === twoSidedMaterial) {
				const value = new StandardMaterial();
				value.setDoubleSided(true);
				return { value };
			}
			const entry = database.entry(reference);
			const label = entry?.path ?? reference;
			if (!entry?.material) return { error: "无法加载材质 " + label + (entry?.error ? " · " + entry.error : "") };
			const material = new StandardMaterial();
			material.baseColor = new Color(...entry.material.baseColor);
			material.alphaMode = alphaModes.indexOf(entry.material.alphaMode);
			material.alphaCutoff = entry.material.alphaCutoff;
			material.setDoubleSided(entry.material.doubleSided);
			const texture = entry.material.baseColorTexture;
			if (texture) {
				const image = database.texture(texture);
				if (!image) return { value: material, error: "材质 " + label + " 缺少贴图 " + (database.assetPath(texture) || texture) };
				material.setBaseColorTexture(image);
			}
			return { value: material };
		},
	};
}

export const projects = {
	info() {
		return active && { name: active.name, root: active.root, file: active.file };
	},
	list() {
		return readRoots().map(root => {
			const name = storedName(root);
			return { root, name: name || basename(root), missing: !name };
		});
	},
	forget(root: string) {
		return result(() => writeRoots(readRoots().filter(item => item !== root)));
	},
	initialize(path: string) {
		if (!path) return;
		const root = Filesystem.absolutePath(path);
		if (basename(root) === projectFile || Filesystem.pathKind(root + "/" + projectFile) === "file") open(root);
		else changeDirectory(root);
	},
	createProject(parentDirectory: string, name: string) {
		return result(() => {
			name = name.trim();
			if (!validName(name) || /[\\/:*?"<>|\x00-\x1f]|\.$/.test(name))
				throw new Error("项目名称必须是有效的文件夹名称");
			const parent = parentDirectory && Filesystem.absolutePath(parentDirectory);
			if (!parent || Filesystem.pathKind(parent) !== "directory")
				throw new Error("请选择已有的父目录");
			const root = parent.replace(/\/$/, "") + "/" + name;
			if (Filesystem.pathKind(root) !== "missing") throw new Error("父目录中已存在同名文件或文件夹");
			if (!Filesystem.createDirectory(root, false)) throw new Error("无法创建项目目录");

			const assets = root + "/Assets";
			const ignore = root + "/.gitignore";
			const config = root + "/" + projectFile;
			try {
				if (!Filesystem.createDirectory(assets, false)) throw new Error("无法创建 Assets 目录");
				if (!Filesystem.writeText(ignore, "/Library/\n")) throw new Error("无法写入项目 .gitignore");
				if (!writeJson(config, { version: 1, name })) throw new Error("无法写入项目配置");
				for (const file of scriptProjectFiles) {
					if (!Filesystem.copyFile(editorAsset("project-template/" + file), root + "/" + file))
						throw new Error("无法写入 TypeScript 项目模板：" + file);
				}
				open(root);
			} catch (error) {
				Filesystem.remove(config);
				Filesystem.remove(ignore);
				for (const file of scriptProjectFiles) Filesystem.remove(root + "/" + file);
				Filesystem.remove(assets);
				Filesystem.remove(root);
				throw error;
			}
		});
	},
	openProject(directory: string) {
		return result(() => open(directory));
	},
	closeProject() {
		return result(() => {
			changeDirectory(unmanagedRoot);
			active = undefined;
		});
	},
	renameProject(name: string) {
		return result(() => {
			const project = requireProject();
			if (!validName(name)) throw new Error("请输入项目名称");
			const config = readJson(project.file);
			if (!isRecord(config)) throw new Error("项目配置不可读");
			if (!writeJson(project.file, { ...config, name })) throw new Error("无法写入项目配置");
			project.name = name;
		});
	},
	canRefreshFiles(paths: readonly string[]) {
		return active?.database.canRefreshFiles(paths) ?? false;
	},
	changeAsset(operation: AssetOperation, source: string, folder?: string) {
		return changeAsset(requireProject().root, operation, source, folder);
	},
	refreshAssets(paths?: readonly string[]) {
		return result(() => {
			const { database } = requireProject();
			if (paths) database.refreshFiles(paths);
			else database.refresh();
		});
	},
	assetEntries() {
		return active?.database.assets() ?? [];
	},
	metadataChanged(path: string) {
		return active?.database.metadataChanged(path) ?? false;
	},
	assetPath(guid: string) {
		return active?.database.assetPath(guid) ?? "";
	},
	scriptAsset(guid: string) {
		const entry = active?.database.entry(guid);
		return entry?.importer === "ScriptImporter" ? entry : undefined;
	},
	importedTexture(guid: string) {
		return active?.database.texture(guid);
	},
	importedMesh(path: string) {
		return active?.database.mesh(path);
	},
	createMaterial(path: string) {
		return requireProject().database.createMaterial(path);
	},
	createScript(path: string) {
		return requireProject().database.createScript(path);
	},
	saveMaterial(guid: string, data: MaterialData) {
		requireProject().database.saveMaterial(guid, data);
	},
	applySceneReferences(root: Node, resources: SceneReferences) {
		return resources.apply(root, documentAssets(requireProject().database));
	},
	documentKind(path: string): DocumentKind | undefined {
		if (!isDocumentPath(path)) return;
		try {
			const absolute = requireProject().database.documentPath(path);
			if (Filesystem.pathKind(absolute) !== "file") return;
			const value = readJson(absolute);
			if (!isRecord(value)) return;
			if (value.kind === "scene" || value.kind === "prefab") return value.kind;
			if (!("version" in value) && ("name" in value || "children" in value || "components" in value)) return "scene";
		} catch {
			return undefined;
		}
	},
	readDocument(path: string, expectedKind?: DocumentKind) {
		if (!isDocumentPath(path)) throw new Error("文件扩展名应为 " + documentSuffix);
		const { database } = requireProject();
		const absolute = database.documentPath(path);
		if (Filesystem.pathKind(absolute) !== "file") throw new Error("文档不存在 " + path);
		const hash = Filesystem.contentHash(absolute);
		if (!hash) throw new Error("无法读取文档 " + path);
		const value = readJson(absolute);
		const kind: DocumentKind = isRecord(value) && value.kind === "prefab" ? "prefab" : "scene";
		if (expectedKind && expectedKind !== kind) throw new Error("文档类型不匹配");
		const resources = new SceneReferences();
		const root = deserializeDocument(value, kind, resources);
		const issues = resources.apply(root, documentAssets(database));
		if (Filesystem.contentHash(absolute) !== hash) throw new Error("读取时文档已被修改 " + path);
		return { root, path, hash, kind, resources, issues };
	},
	saveDocument(path: string, kind: DocumentKind, root: Node, hash?: string, resources?: SceneReferences) {
		if (!isDocumentPath(path)) throw new Error("文件扩展名应为 " + documentSuffix);
		const { database } = requireProject();
		const absolute = database.documentPath(path);
		const kindOnDisk = Filesystem.pathKind(absolute);
		if (hash ? kindOnDisk !== "file" || Filesystem.contentHash(absolute) !== hash :
			kindOnDisk !== "missing" || Filesystem.pathKind(absolute + ".meta") !== "missing")
			throw new Error(hash ? "文档已在磁盘上更改 " + path : "已有同名文件或 .meta " + path);

		const value = serializeDocument(kind, root, documentAssets(database), resources);
		if (!writeJson(absolute, value)) throw new Error("无法保存文档 " + path);
		if (!hash) {
			try { database.registerDocument(path); }
			catch (error) {
				Filesystem.remove(absolute);
				throw error;
			}
		}
		return { path, hash: Filesystem.contentHash(absolute) };
	},
	importResource(path: string, destination: string) {
		try { return { path: requireProject().database.importResource(path, destination) }; }
		catch (error) { return { error: errorMessage(error) }; }
	},
	createAssetFolder(path: string) {
		return result(() => requireProject().database.createFolder(path));
	},
};
