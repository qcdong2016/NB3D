import { AssetDatabase, errorMessage } from "./assets/database";
import { basename, isRecord, parentPath, readJson, writeJson } from "./assets/files";

const projectFile = "vibe.project.json";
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
	if (basename(root) === projectFile) root = parentPath(root);
	const file = root + "/" + projectFile;
	const config = readJson(file);
	if (!isRecord(config) || config.version !== 1 || typeof config.name !== "string" || !validName(config.name))
		throw new Error("缺少有效的 " + projectFile);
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
	createProject(directory: string, name: string) {
		return result(() => {
			if (!directory || !validName(name)) throw new Error("请输入项目名称和目录");
			if (Filesystem.pathKind(directory) === "symlink") throw new Error("项目目录不能是符号链接");
			const root = Filesystem.absolutePath(directory);
			if (!root) throw new Error("无效的项目目录");
			const kind = Filesystem.pathKind(root);
			if (kind !== "missing" && !Filesystem.isEmptyDirectory(root))
				throw new Error("请选择空目录或输入新目录");

			const assets = root + "/Assets";
			const ignore = root + "/.gitignore";
			const config = root + "/" + projectFile;
			if (!Filesystem.createDirectory(assets, true)) throw new Error("无法创建项目目录");
			try {
				if (!Filesystem.writeText(ignore, "/Library/\n")) throw new Error("无法写入项目 .gitignore");
				if (!writeJson(config, { version: 1, name })) throw new Error("无法写入项目配置");
				open(root);
			} catch (error) {
				Filesystem.remove(config);
				Filesystem.remove(ignore);
				Filesystem.remove(assets);
				if (kind === "missing") Filesystem.remove(root);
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
	refreshAssets() {
		return result(() => requireProject().database.refresh());
	},
	assetEntries() {
		return active?.database.assets() ?? [];
	},
	assetPath(guid: string) {
		return active?.database.assetPath(guid) ?? "";
	},
	importedTexture(guid: string) {
		return active?.database.texture(guid);
	},
	importedMesh(path: string) {
		return active?.database.mesh(path);
	},
	importResource(path: string, destination: string) {
		try { return { path: requireProject().database.importResource(path, destination) }; }
		catch (error) { return { error: errorMessage(error) }; }
	},
	createAssetFolder(path: string) {
		return result(() => requireProject().database.createFolder(path));
	},
};
