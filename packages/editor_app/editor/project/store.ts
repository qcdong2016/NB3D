import {
	captureInstances, editOverrides, expandDocument, newNodeId, packDocument, prefabDetails,
	prefabVersion, unpackDocument, type PrefabAction, type PrefabLink,
} from "../scene/prefab";
import { expect, record } from "../scene/document-values";
import type { TextureSettings } from "../../../core/editor/assets/texture-settings";
import { homedir } from "node:os";
import { relative } from "node:path";
import type { NativeAsset } from "../assets/native-assets";
import { cpSync, rmSync } from "node:fs";
import { t } from "../i18n";
import { text } from "../text";
import { assetDirectories, AssetDatabase, errorMessage } from "../assets/database";
import { basename, isRecord, parentPath, readJson, writeJson } from "../assets/files";
import { deserializeDocument, documentKind, documentSuffix, serializeDocument, type SavedDocument, type DocumentKind } from "../scene/scene-document";
import { SceneReferences, type SceneAssets } from "../scene/scene-references";
import type { MaterialData } from "../../../core/editor/assets/materials";
import { isAssetReference, parseAssetReference, type AssetReference } from "../assets/reference";
import { changeAsset, type AssetOperation } from "../assets/operations";
import { scriptProjectFiles, scriptTemplateFile } from "../scripts/project";
import { editorAsset } from "../runtime/paths";

const projectFile = "nb3d.project.json";
const unmanagedRoot = Filesystem.currentDirectory();

interface OpenProject {
	name: string;
	root: string;
	file: string;
	database: AssetDatabase;
}

let active: OpenProject | undefined;
const shared = new AssetDatabase(homedir().replaceAll("\\", "/") + "/.nb3d/Shared");
const registryDirectory = Filesystem.preferenceDirectory("NB3D", "Editor");
const registryFile = registryDirectory && registryDirectory + "projects.json";

interface RegisteredProject {
	root: string;
	favorite?: boolean;
}

function readRegistry(): RegisteredProject[] {
	if (!registryFile) return [];
	const data = readJson(registryFile);
	if (!isRecord(data) || !Array.isArray(data.projects)) return [];
	return data.projects.flatMap(item => isRecord(item) && typeof item.root === "string"
		? [{ root: item.root, favorite: item.favorite === true || undefined }] : []);
}

function writeRegistry(entries: RegisteredProject[]) {
	if (!registryFile || !writeJson(registryFile, { version: 1, projects: entries }))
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

function inspectProject({ root, favorite }: RegisteredProject) {
	const folderExists = Filesystem.pathKind(root) === "directory";
	const name = folderExists ? projectName(root + "/" + projectFile) : "";
	const available = Boolean(name) && Filesystem.pathKind(root + "/" + assetDirectories[0]) === "directory";
	return { root, favorite: Boolean(favorite), name: name || basename(root), available, folderExists };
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
	const database = new AssetDatabase(root, shared);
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

function projectConfig(file = requireProject().file) {
	const config = readJson(file);
	if (!isRecord(config) || config.version !== 1) throw new Error(t(text.couldNotReadTheProjectConfiguration));
	return config;
}

function documentAssets(database: AssetDatabase): SceneAssets {
	return {
		scriptDefinition(reference) {
			const info = database.entry(reference)?.imported;
			return info?.kind === "script" ? info.component : undefined;
		},
		sourceReference: path => database.sourceReference(path),
		textureReference: path => database.textureReference(path),
		textureArtifact: reference => database.textureArtifact(reference),
		loadResource: (reference, type) => database.loadResource(reference, type),
	};
}

function prefabData(database: AssetDatabase, source: AssetReference) {
	const child = database.modelSubasset(source);
	if (child?.kind === "prefab") return { value: child.document, hash: JSON.stringify(child.document) };
	const path = database.assetPath(source);
	if (!path) {
		const root = "nid://000000000000";
		const value: SavedDocument = { version: prefabVersion, root, objects: [{ type: "Node", id: root, name: t(text.missingPrefab) }] };
		return { value, hash: "" };
	}
	expect(documentKind(path) === "prefab", t(text.documentNotFound) + " " + source);
	const absolute = database.documentPath(path);
	const hash = Filesystem.contentHash(absolute);
	expect(hash, t(text.couldNotReadDocument) + " " + path);
	const value = readJson(absolute) as SavedDocument;
	expect(Filesystem.contentHash(absolute) === hash, t(text.theDocumentChangedWhileItWasBeingRead) + " " + path);
	return { value, hash };
}

function restoreDocument(database: AssetDatabase, value: SavedDocument, kind: DocumentKind, path?: string,
	previous?: SceneReferences, pending?: { source: AssetReference; value: SavedDocument }) {
	const resources = new SceneReferences(kind);
	for (const [key, edit] of previous?.edits ?? []) resources.edits.set(key, edit);
	const cache = new Map<AssetReference, SavedDocument>();
	const owner = path && database.sourceReference(path);
	const { flat, links } = expandDocument(value, source => {
		if (source === pending?.source) return pending.value;
		const known = cache.get(source);
		if (known) return known;
		const loaded = prefabData(database, source);
		cache.set(source, loaded.value);
		resources.dependencies.set(source, loaded.hash);
		return loaded.value;
	}, owner ? [owner] : []);
	const root = deserializeDocument(flat, resources);
	const assets = documentAssets(database);
	resources.registerInstances(links);
	const issues = resources.apply(root, assets);
	// Compare edits against engine-normalized values, not authored JSON defaults or float precision.
	if (links.length) captureInstances(links, serializeDocument(root, assets, resources));
	return { root, resources, issues };
}

function snapshot(root: Node, resources: SceneReferences) {
	return serializeDocument(root, documentAssets(requireProject().database), resources);
}

export const projects = {
	info() {
		return active && { name: active.name, root: active.root, file: active.file };
	},
	list() {
		return readRegistry().map(inspectProject);
	},
	forgetUnavailable() {
		return result(() => {
			const entries = readRegistry();
			const available = entries.filter(entry => inspectProject(entry).available);
			if (available.length !== entries.length) writeRegistry(available);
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
		shared.initializeShared();
		if (!path) return;
		const root = Filesystem.absolutePath(path);
		if (basename(root) === projectFile || Filesystem.pathKind(root + "/" + projectFile) === "file") open(root);
		else changeDirectory(root);
	},
	createProject(parentDirectory: string, name: string, template: "blank" | "example" = "blank") {
		return result(() => {
			name = name.trim();
			if (!validName(name) || /[\\/:*?"<>|\x00-\x1f]|\.$/.test(name))
				throw new Error(t(text.invalidProjectFolderName));
			const parent = parentDirectory && Filesystem.absolutePath(parentDirectory);
			if (!parent || Filesystem.pathKind(parent) !== "directory")
				throw new Error(t(text.selectAnExistingParentFolder));
			const root = parent.replace(/\/$/, "") + "/" + name;
			if (Filesystem.pathKind(root) !== "missing") throw new Error(t(text.projectFolderNameConflict));
			if (template === "example") {
				try {
					const source = editorAsset("examples");
					cpSync(source, root, {
						recursive: true,
						filter: path => {
							// The example's root configs reference the source tree. Install the standalone templates below.
							const file = relative(source, path);
							return !scriptProjectFiles.includes(file) && !/(?:^|[\\/])(?:Library|node_modules|dist|\.git|\.DS_Store)$/.test(file);
						},
					});
					const config = root + "/" + projectFile;
					if (!writeJson(config, { ...projectConfig(config), name }))
						throw new Error(t(text.couldNotWriteTheProjectConfiguration));
					for (const file of scriptProjectFiles) {
						if (!Filesystem.copyFile(scriptTemplateFile(file), root + "/" + file))
							throw new Error(t(text.writeProjectTemplateFailed, { path: file }));
					}
				} catch (error) {
					rmSync(root, { recursive: true, force: true });
					throw error;
				}
				open(root);
				return;
			}
			if (template !== "blank") throw new Error(t(text.selectAProjectTemplate));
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
			const config = projectConfig();
			if (!writeJson(project.file, { ...config, name })) throw new Error(t(text.couldNotWriteTheProjectConfiguration));
			project.name = name;
		});
	},
	layerNames(): Record<string, string> {
		const { layers } = projectConfig();
		if (!isRecord(layers)) return {};
		return Object.fromEntries(Object.entries(layers).filter((entry): entry is [string, string] =>
			typeof entry[1] === "string" && validName(entry[1])));
	},
	setLayerNames(layers: Record<string, string>) {
		if (!writeJson(requireProject().file, { ...projectConfig(), layers }))
			throw new Error(t(text.couldNotWriteTheProjectConfiguration));
	},
	startupScene() {
		const { startupScene } = projectConfig();
		if (isAssetReference(startupScene) && documentKind(this.assetPath(startupScene)) === "scene") return startupScene;
	},
	setStartupScene(path: string) {
		const project = requireProject();
		const startupScene = project.database.sourceReference(path);
		if (!startupScene || documentKind(path) !== "scene") throw new Error(t(text.selectASceneFile));
		if (!writeJson(project.file, { ...projectConfig(), startupScene }))
			throw new Error(t(text.couldNotWriteTheProjectConfiguration));
		return startupScene;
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
	createNativeAsset(path: string, initial?: NativeAsset) {
		return requireProject().database.createNativeAsset(path, initial);
	},
	saveNativeAsset(reference: AssetReference, value: NativeAsset, hash: string) {
		return requireProject().database.saveNativeAsset(reference, value, hash);
	},
	createMaterial(path: string) {
		return requireProject().database.createMaterial(path);
	},
	createScript(path: string) {
		return requireProject().database.createScript(path);
	},
	saveTextureSettings(reference: AssetReference, settings: TextureSettings) {
		requireProject().database.saveTextureSettings(reference, settings);
	},
	saveMaterial(reference: AssetReference, data: MaterialData) {
		requireProject().database.saveMaterial(reference, data);
	},
	resourceType(reference: AssetReference) {
		return active?.database.resource(reference)?.type.name;
	},
	sourceReference(path: string) {
		return active?.database.sourceReference(path);
	},
	loadMaterial(reference: AssetReference) {
		const { value, error } = requireProject().database.loadResource(reference, "StandardMaterial");
		return { value: value instanceof StandardMaterial ? value : undefined,
			error: error ?? (value ? undefined : t(text.loadMaterialFailed) + " " + reference) };
	},
	applySceneReferences(root: Node, resources: SceneReferences) {
		return resources.apply(root, documentAssets(requireProject().database));
	},
	playScene(reference: AssetReference, edited?: { path?: string; root: Node; resources: SceneReferences }) {
		const { database } = requireProject();
		if (!database.scriptsReady) throw new Error(t(text.projectScriptBuildFailed));
		if (!edited?.path || edited.path !== database.assetPath(reference)) return this.readDocument(reference, "scene");
		const assets = documentAssets(database);
		const snapshot = serializeDocument(edited.root, assets, edited.resources, false);
		const resources = new SceneReferences("scene");
		for (const [key, edit] of edited.resources.edits) {
			const value = edit.read();
			resources.edits.set(key, { hash: edit.hash, read: () => value });
		}
		const root = deserializeDocument(snapshot, resources);
		resources.registerInstances(edited.resources.links);
		for (const [source, hash] of edited.resources.dependencies) resources.dependencies.set(source, hash);
		return { root, path: edited.path, resources, issues: resources.apply(root, assets) };
	},
	readDocument(reference: AssetReference, expectedKind?: DocumentKind) {
		const { database } = requireProject();
		const parsed = parseAssetReference(reference);
		const path = parsed?.kind === "path" ? parsed.path : database.assetPath(reference);
		if (!path) throw new Error(t(text.documentNotFound) + " " + reference);
		const child = database.modelSubasset(reference);
		const kind = child?.kind === "prefab" ? "prefab" : documentKind(path);
		if (!kind) throw new Error(t(text.expectedFileExtension) + " " + Object.values(documentSuffix).join(", "));
		if (expectedKind && expectedKind !== kind) throw new Error(t(text.documentTypeDoesNotMatch));
		let absolute: string | undefined, hash: string | undefined, value: unknown;
		if (child?.kind === "prefab") {
			value = child.document;
		} else {
			absolute = database.documentPath(path);
			if (Filesystem.pathKind(absolute) !== "file") throw new Error(t(text.documentNotFound) + " " + path);
			hash = Filesystem.contentHash(absolute);
			if (!hash) throw new Error(t(text.couldNotReadDocument) + " " + path);
			value = readJson(absolute);
		}
		const restored = restoreDocument(database, record(value, t(text.document)) as unknown as SavedDocument, kind, path);
		if (absolute && Filesystem.contentHash(absolute) !== hash) throw new Error(t(text.theDocumentChangedWhileItWasBeingRead) + " " + path);
		return { ...restored, path, hash, kind };
	},
	createInstance(source: AssetReference, owner?: string) {
		const id = newNodeId();
		expect(this.assetPath(source), t(text.documentNotFound) + " " + source);
		return restoreDocument(requireProject().database, {
			version: prefabVersion, root: id, objects: [], instances: [{ id, source }],
		}, "prefab", owner);
	},
	prefabsChanged(resources: SceneReferences) {
		const { database } = requireProject();
		for (const [source, hash] of resources.dependencies)
			if (prefabData(database, source).hash !== hash) return true;
		return false;
	},
	prefabOverrides(root: Node, resources: SceneReferences, link: PrefabLink) {
		return prefabDetails(packDocument(snapshot(root, resources), resources.links), link, resources.links);
	},
	rebuildDocument(current: { kind: DocumentKind; path?: string; root: Node; resources: SceneReferences },
		action?: PrefabAction) {
		const { database } = requireProject();
		const flat = snapshot(current.root, current.resources);
		const links = current.resources.links;
		if (action?.kind === "remove") flat.objects = flat.objects.filter(item => item.id !== action.component);
		const packed = action?.kind === "unpack" || action?.kind === "unpackAll"
			? unpackDocument(flat, links, action.link, action.kind === "unpackAll") : packDocument(flat, links);
		if (action?.kind === "revert") editOverrides(packed, action, links);
		if (action?.kind !== "apply") return restoreDocument(database, packed, current.kind, current.path, current.resources);

		const source = action.link.instance.source;
		const path = database.assetPath(source);
		expect(documentKind(path) === "prefab", t(text.documentTypeDoesNotMatch));
		const absolute = database.documentPath(path);
		const { hash, value } = prefabData(database, source);
		expect(hash === current.resources.dependencies.get(source) && !this.prefabsChanged(current.resources),
			t(text.theDocumentHasChangedOnDisk) + " " + path);
		editOverrides(packed, action, links, value);
		// Validate both documents before committing any changes to the shared source.
		restoreDocument(database, value, "prefab", path);
		const next = restoreDocument(database, packed, current.kind, current.path, current.resources, { source, value });
		expect(Filesystem.contentHash(absolute) === hash, t(text.theDocumentHasChangedOnDisk) + " " + path);
		expect(writeJson(absolute, value), t(text.couldNotSaveDocument) + " " + path);
		next.resources.dependencies.set(source, Filesystem.contentHash(absolute));
		return next;
	},
	saveDocument(path: string, kind: DocumentKind, root: Node, hash?: string, resources?: SceneReferences) {
		if (documentKind(path) !== kind) throw new Error(t(text.expectedFileExtension) + " " + documentSuffix[kind]);
		const { database } = requireProject();
		const absolute = database.documentPath(path);
		const kindOnDisk = Filesystem.pathKind(absolute);
		if (hash ? kindOnDisk !== "file" || Filesystem.contentHash(absolute) !== hash :
			kindOnDisk !== "missing" || Filesystem.pathKind(absolute + ".meta") !== "missing")
			throw new Error(hash ? t(text.theDocumentHasChangedOnDisk) + " " + path : t(text.fileOrMetaExists) + " " + path);

		const refs = resources ?? new SceneReferences(kind);
		const value = packDocument(snapshot(root, refs), refs.links);
		if (value.instances?.length) {
			const owner = database.sourceReference(path);
			const cache = new Map<AssetReference, SavedDocument>();
			expandDocument(value, source => {
				if (!cache.has(source)) cache.set(source, prefabData(database, source).value);
				return cache.get(source)!;
			}, owner ? [owner] : []);
		}
		for (const [key, edit] of resources?.edits ?? []) {
			edit.hash = database.saveNativeAsset(key, edit.read(), edit.hash);
		}
		if (!writeJson(absolute, value)) throw new Error(t(text.couldNotSaveDocument) + " " + path);
		if (!hash) {
			try { database.registerDocument(path); }
			catch (error) {
				Filesystem.remove(absolute);
				throw error;
			}
		}
		resources?.edits.clear();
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
