import { t } from "../i18n";
import { text } from "../text";
import { assetDirectories, AssetDatabase, errorMessage } from "../assets/database";
import { basename, isRecord, parentPath, readJson, writeJson } from "../assets/files";
import { deserializeDocument, documentSuffix, documentVersion, isDocumentPath, serializeDocument, type DocumentKind } from "../scene/scene-document";
import { SceneReferences, type SceneAssets } from "../scene/scene-references";
import { alphaModes, type MaterialData } from "../assets/materials";
import { assetObjectType, parseAssetReference, type AssetReference } from "../assets/reference";
import { assignable } from "../inspector/reflected-fields";
import { changeAsset, type AssetOperation } from "../assets/operations";
import { scriptProjectFiles, scriptTemplateFile } from "../scripts/project";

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

interface RegisteredProject {
	root: string;
	favorite?: boolean;
}

function readRegistry(): RegisteredProject[] {
	const data = readJson(registryFile);
	if (!isRecord(data) || !Array.isArray(data.projects)) return [];
	return data.projects.flatMap(item => isRecord(item) && typeof item.root === "string"
		? [{ root: item.root, favorite: item.favorite === true || undefined }] : []);
}

function writeRegistry(entries: RegisteredProject[]) {
	const directory = parentPath(registryFile);
	if (Filesystem.pathKind(directory) !== "directory" && !Filesystem.createDirectory(directory, true))
		throw new Error(t(text.couldNotSaveRecentProjects));
	if (!writeJson(registryFile, { version: 1, projects: entries }))
		throw new Error(t(text.couldNotSaveRecentProjects));
}

function remember(root: string) {
	const entries = readRegistry();
	writeRegistry([entries.find(item => item.root === root) ?? { root }, ...entries.filter(item => item.root !== root)]);
}

function projectName(file: string) {
	const config = readJson(file);
	return isRecord(config) && config.version === 1 && typeof config.name === "string" && validName(config.name)
		? config.name : "";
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
	if (!Filesystem.setCurrentDirectory(root)) throw new Error(t(text.couldNotSwitchProjectDirectories));
	app.clearResourceCache();
}

function open(directory: string) {
	if (!directory) throw new Error(t(text.enterAProjectFolder));
	let root = Filesystem.absolutePath(directory);
	if (!root) throw new Error(t(text.resolveProjectFolderFailed));
	if (basename(root) === projectFile && Filesystem.pathKind(root) !== "directory") root = parentPath(root);
	const file = root + "/" + projectFile;
	const name = projectName(file);
	if (!name) throw new Error(t(text.missingOrInvalid) + " " + projectFile);
	if (Filesystem.pathKind(root + "/" + assetDirectories[0]) !== "directory")
		throw new Error(t(text.theProjectIsMissingItsAssetsFolder));
	const database = new AssetDatabase(root);
	database.refresh();
	changeDirectory(root);
	active = { name, root, file, database };
	try { remember(root); }
	catch (error) {
		active = undefined;
		changeDirectory(unmanagedRoot);
		throw error;
	}
}

function requireProject() {
	if (!active) throw new Error(t(text.openAProjectFirst));
	return active;
}

function documentAssets(database: AssetDatabase): SceneAssets {
	return {
		sourcePath: reference => database.sourcePath(reference),
		scriptDefinition(reference, component) {
			const info = database.entry(reference)?.imported;
			return info?.kind === "script" ? info.components.find(item => item.id === component) : undefined;
		},
		sourceReference: path => database.sourceReference(path),
		loadMesh(reference, skinned) {
			const resource = database.modelSubasset(reference);
			if (!resource) return database.mesh(database.assetPath(reference));
			const artifact = database.modelArtifact(reference);
			return resource.kind === "mesh" && artifact ? ModelAsset.loadMesh(artifact, resource.index, !skinned) : undefined;
		},
		modelSubasset: reference => database.modelSubasset(reference),
		modelArtifact: reference => database.modelArtifact(reference),
		textureReference: path => database.textureReference(path),
		textureArtifact: guid => database.textureArtifact(guid),
		audioArtifact: guid => database.audioArtifact(guid),
		loadResource(reference, requiredType) {
			const entry = database.entry(reference);
			if (!entry) return;
			const subasset = database.modelSubasset(reference);
			const type = assetObjectType(entry, subasset);
			if (!type || !assignable(VibeRegistry.find(type), requiredType)) return;
			switch (type) {
				case "Texture2D": return database.texture(reference);
				case "Mesh": return this.loadMesh(reference, false);
				case "StandardMaterial": return this.loadMaterial(reference).value;
				case "AudioClip": return entry.artifact ? ResourceCache.load(AudioClip, entry.artifact) : undefined;
				case "Skeleton": return subasset?.kind === "skeleton" ? subasset.resource : undefined;
				case "AnimationClip":
					return subasset?.kind === "clip" && entry.artifact ? ModelAsset.loadClip(entry.artifact, subasset.index) : undefined;
			}
		},
		loadMaterial(reference) {
			const entry = database.entry(reference);
			const label = entry?.path ?? reference;
			const resource = database.modelSubasset(reference);
			if (resource) {
				const material = resource.kind === "material" && entry?.imported?.kind === "model" && entry.artifact
					? ModelAsset.loadMaterial(entry.artifact, resource.index) : undefined;
				return material ? { value: material } : { error: t(text.loadMaterialFailed) + " " + reference };
			}
			if (!entry?.material) return { error: t(text.loadMaterialFailed) + " " + label + (entry?.error ? " · " + entry.error : "") };
			const material = new StandardMaterial();
			material.baseColor = new Color(...entry.material.baseColor);
			material.alphaMode = alphaModes.indexOf(entry.material.alphaMode);
			material.alphaCutoff = entry.material.alphaCutoff;
			material.setDoubleSided(entry.material.doubleSided);
			const texture = entry.material.baseColorTexture;
			if (texture) {
				const image = database.texture(texture);
				if (!image) return { value: material, error: t(text.materialTextureMissing, { material: label, texture: database.assetPath(texture) || texture }) };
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
		return readRegistry().map(({ root, favorite }) => {
			const folderExists = Filesystem.pathKind(root) === "directory";
			const name = folderExists ? projectName(root + "/" + projectFile) : "";
			const available = Boolean(name) && Filesystem.pathKind(root + "/" + assetDirectories[0]) === "directory";
			return { root, favorite: Boolean(favorite), name: name || basename(root), available, folderExists };
		});
	},
	setFavorite(root: string, favorite: boolean) {
		return result(() => writeRegistry(readRegistry().map(entry => entry.root === root
			? { root, favorite: favorite || undefined } : entry)));
	},
	forget(root: string) {
		return result(() => writeRegistry(readRegistry().filter(item => item.root !== root)));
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
				throw new Error(t(text.invalidProjectFolderName));
			const parent = parentDirectory && Filesystem.absolutePath(parentDirectory);
			if (!parent || Filesystem.pathKind(parent) !== "directory")
				throw new Error(t(text.selectAnExistingParentFolder));
			const root = parent.replace(/\/$/, "") + "/" + name;
			if (Filesystem.pathKind(root) !== "missing") throw new Error(t(text.projectFolderNameConflict));
			if (!Filesystem.createDirectory(root, false)) throw new Error(t(text.couldNotCreateTheProjectFolder));

			const assets = root + "/Assets";
			const ignore = root + "/.gitignore";
			const config = root + "/" + projectFile;
			try {
				if (!Filesystem.createDirectory(assets, false)) throw new Error(t(text.couldNotCreateTheAssetsFolder));
				if (!Filesystem.writeText(ignore, "/Library/\n/node_modules/\n/dist/\n"))
					throw new Error(t(text.couldNotWriteTheProjectGitignore));
				if (!writeJson(config, { version: 1, name })) throw new Error(t(text.couldNotWriteTheProjectConfiguration));
				for (const file of scriptProjectFiles) {
					if (!Filesystem.copyFile(scriptTemplateFile(file), root + "/" + file))
						throw new Error(t(text.writeProjectTemplateFailed, { path: file }));
				}
			} catch (error) {
				Filesystem.remove(config);
				Filesystem.remove(ignore);
				for (const file of scriptProjectFiles) Filesystem.remove(root + "/" + file);
				Filesystem.remove(assets);
				Filesystem.remove(root);
				throw error;
			}
			open(root);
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
			if (!validName(name)) throw new Error(t(text.enterAProjectName));
			const config = readJson(project.file);
			if (!isRecord(config)) throw new Error(t(text.couldNotReadTheProjectConfiguration));
			if (!writeJson(project.file, { ...config, name })) throw new Error(t(text.couldNotWriteTheProjectConfiguration));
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
	assetPath(guid: AssetReference) {
		return active?.database.assetPath(guid) ?? "";
	},
	assetEntry(reference: AssetReference) {
		return active?.database.entry(reference);
	},
	modelSubasset(reference: AssetReference) {
		return active?.database.modelSubasset(reference);
	},
	scriptAsset(guid: AssetReference) {
		const entry = active?.database.entry(guid);
		return entry?.importer === "ScriptImporter" ? entry : undefined;
	},
	importedTexture(guid: AssetReference) {
		return active?.database.texture(guid);
	},
	assetEntryAtPath(path: string) {
		return active?.database.entryAtPath(path);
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
	saveMaterial(reference: AssetReference, data: MaterialData) {
		requireProject().database.saveMaterial(reference, data);
	},
	loadMaterial(reference: AssetReference) {
		return documentAssets(requireProject().database).loadMaterial(reference);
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
			if (!isRecord(value) || value.version !== documentVersion) return;
			if (value.kind === "scene" || value.kind === "prefab") return value.kind;
		} catch {
			return undefined;
		}
	},
	readDocument(reference: AssetReference, expectedKind?: DocumentKind) {
		const { database } = requireProject();
		const parsed = parseAssetReference(reference);
		const path = parsed?.kind === "path" ? parsed.path : database.assetPath(reference);
		if (!path) throw new Error(t(text.documentNotFound) + " " + reference);
		const child = database.modelSubasset(reference);
		let absolute: string | undefined, hash: string | undefined, value: unknown;
		if (child?.kind === "prefab") {
			value = child.document;
		} else {
			if (!isDocumentPath(path)) throw new Error(t(text.expectedFileExtension) + " " + documentSuffix);
			absolute = database.documentPath(path);
			if (Filesystem.pathKind(absolute) !== "file") throw new Error(t(text.documentNotFound) + " " + path);
			hash = Filesystem.contentHash(absolute);
			if (!hash) throw new Error(t(text.couldNotReadDocument) + " " + path);
			value = readJson(absolute);
		}
		const kind: DocumentKind = isRecord(value) && value.kind === "prefab" ? "prefab" : "scene";
		if (expectedKind && expectedKind !== kind) throw new Error(t(text.documentTypeDoesNotMatch));
		const resources = new SceneReferences();
		const root = deserializeDocument(value, kind, resources);
		const issues = resources.apply(root, documentAssets(database));
		if (absolute && Filesystem.contentHash(absolute) !== hash) throw new Error(t(text.theDocumentChangedWhileItWasBeingRead) + " " + path);
		return { root, path, hash, kind, resources, issues };
	},
	saveDocument(path: string, kind: DocumentKind, root: Node, hash?: string, resources?: SceneReferences) {
		if (!isDocumentPath(path)) throw new Error(t(text.expectedFileExtension) + " " + documentSuffix);
		const { database } = requireProject();
		const absolute = database.documentPath(path);
		const kindOnDisk = Filesystem.pathKind(absolute);
		if (hash ? kindOnDisk !== "file" || Filesystem.contentHash(absolute) !== hash :
			kindOnDisk !== "missing" || Filesystem.pathKind(absolute + ".meta") !== "missing")
			throw new Error(hash ? t(text.theDocumentHasChangedOnDisk) + " " + path : t(text.fileOrMetaExists) + " " + path);

		const value = serializeDocument(kind, root, documentAssets(database), resources);
		if (!writeJson(absolute, value)) throw new Error(t(text.couldNotSaveDocument) + " " + path);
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
