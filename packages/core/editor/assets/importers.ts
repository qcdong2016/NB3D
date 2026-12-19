import { defaultTextureSettings, textureFormats, type TextureSettings } from "./texture-settings";
import { dirname, join } from "node:path";
import { t } from "../i18n";
import { text } from "../text";
import { importScript, type scriptArtifacts } from "../scripts/import";
import { readScriptInfo, type ScriptInfo } from "../scripts/schema";
import { isRecord, readJson, writeJson } from "./files";
import type { IndexedModelSubasset, ModelInfo } from "./model-info";
import type { AssetDatabase, AssetEntry } from "./database";
import type { AssetReference } from "./reference";

export interface TextureInfo {
	kind: "texture";
	width: number;
	height: number;
	format: string;
}

export interface MeshInfo {
	kind: "mesh";
	vertices: number;
	triangles: number;
	subMeshes: number;
}

export interface SurfaceParameter {
	name: string;
	defaultValue: number | null;
}

interface ShaderInfo {
	kind: "shader";
	entries: number;
	pass?: string;
	parameters?: SurfaceParameter[];
}

interface AudioInfo {
	kind: "audio";
	duration: number;
}

export type ImportInfo = TextureInfo | MeshInfo | ShaderInfo | AudioInfo | ScriptInfo | ModelInfo;
export interface ImportContext {
	texture?: TextureSettings;
	sources: readonly { path: string; source: string }[];
	scriptArtifact: ReturnType<typeof scriptArtifacts>;
}

export interface ResourceResult {
	value?: Resource;
	error?: string;
}

export interface AssetResource {
	type: abstract new (...args: never[]) => Resource;
	load(): ResourceResult;
}

type ResourceProvider = (entry: AssetEntry, reference: AssetReference, subasset: IndexedModelSubasset | undefined,
	database: AssetDatabase) => AssetResource | undefined;

const resourceProviders = new Map<string, ResourceProvider>();

export function registerAssetResource(importer: string, provider: ResourceProvider) {
	resourceProviders.set(importer, provider);
}

export function assetResource(entry: AssetEntry, reference: AssetReference, subasset: IndexedModelSubasset | undefined,
	database: AssetDatabase) {
	return resourceProviders.get(entry.importer)?.(entry, reference, subasset, database);
}

export interface AssetImporter {
	name: string;
	version: number;
	extension: string;
	dependencies?(source: string): readonly string[];
	cacheKey?(context: ImportContext, guid: string, sourceHash: () => string): string;
	run(source: string, output: string, context: ImportContext, guid: string): ImportInfo;
	readInfo(value: unknown): ImportInfo | undefined;
	model?(info: ImportInfo, name: string): ModelInfo | undefined;
	resource?: ResourceProvider;
}

const textureImporter: AssetImporter = {
	name: "TextureImporter",
	version: 5,
	extension: "ktx2",
	cacheKey: (context, _guid, sourceHash) => Bun.SHA256.hash(JSON.stringify([sourceHash(), context.texture]), "hex"),
	resource({ artifact }) {
		return artifact ? { type: Texture2D, load: () => ({ value: ResourceCache.load(Texture2D, artifact) }) } : undefined;
	},
	run(source, output, { texture: settings = defaultTextureSettings }) {
		const [width, height, vkFormat] = app.transcodeImageKtx(source, output, settings.sRGB, settings.mipmaps,
			settings.filter === "kaiser", settings.border, settings.preserveCoverage, settings.alphaCutoff,
			settings.fade, settings.fadeStart, settings.fadeEnd);
		const format = textureFormats.get(vkFormat);
		if (!width || !height || !format) throw new Error(t(text.textureImportFailed));
		return { kind: "texture", width, height, format };
	},
	readInfo(value) {
		if (!isRecord(value) || typeof value.width !== "number" || value.width <= 0 ||
			typeof value.height !== "number" || value.height <= 0 || typeof value.format !== "string") return;
		return { kind: "texture", width: value.width, height: value.height, format: value.format };
	},
};

const scriptImporter: AssetImporter = {
	name: "ScriptImporter",
	version: 8,
	extension: "vscript",
	cacheKey: (context, guid) => context.scriptArtifact(guid).hash,
	run: (_source, output, context, guid) => importScript(context.scriptArtifact(guid), output),
	readInfo: readScriptInfo,
};

const importers = new Map<string, AssetImporter>();
const projectInputs: ((path: string) => boolean)[] = [];

export function registerAssetImporter(extensions: readonly string[], importer: AssetImporter) {
	for (const extension of extensions) importers.set(extension, importer);
	if (importer.resource) registerAssetResource(importer.name, importer.resource);
}

export function registerProjectImportInput(matches: (path: string) => boolean) {
	projectInputs.push(matches);
}

export function isProjectImportInput(path: string) {
	return projectInputs.some(matches => matches(path));
}

registerAssetImporter(["png", "bmp", "tga", "jpg", "jpeg"], textureImporter);
registerAssetImporter(["ts", "tsx"], scriptImporter);

export function importerFor(path: string) {
	if (path.toLowerCase().endsWith(".d.ts")) return;
	const dot = path.lastIndexOf(".");
	return dot > path.lastIndexOf("/") ? importers.get(path.slice(dot + 1).toLowerCase()) : undefined;
}

export function importDependencies(importer: AssetImporter, source: string) {
	const paths = new Set(importer.dependencies?.(source) ?? []);
	for (const path of paths) {
		if (path.split("/").some(part => !part || part === "." || part === ".." || /[\\:\x00-\x1f]/.test(part)))
			throw new Error(t(text.invalidImportDependency) + " " + path);
	}
	return [...paths];
}

export function importAsset(importer: AssetImporter, source: string, cache: string, context: ImportContext, guid: string, dependencies: readonly string[] = []) {
	const sourceHash = () => {
		const hash = Filesystem.contentHash(source);
		if (!hash) throw new Error(t(text.couldNotReadAsset));
		return hash;
	};
	const keyInput = importer.cacheKey?.(context, guid, sourceHash) ?? sourceHash();
	const fingerprint = dependencies.length ? Bun.SHA256.hash(JSON.stringify([keyInput, dependencies.map(path => {
		const hash = Filesystem.contentHash(join(dirname(source), path));
		if (!hash) throw new Error(t(text.missingImportDependency) + " " + path);
		return [path, hash];
	})]), "hex") : keyInput;
	const kind = Filesystem.pathKind(cache);
	if (kind !== "directory" && (kind !== "missing" || !Filesystem.createDirectory(cache, true)))
		throw new Error(t(text.assetCacheDirectoryUnavailable));
	const key = `${cache}/${importer.version}-${fingerprint}`;
	const artifact = `${key}.${importer.extension}`;
	const record = key + ".json";
	const cached = Filesystem.pathKind(artifact) === "file" && importer.readInfo(readJson(record));
	if (cached) return { artifact, imported: cached };

	const temporary = cache + "/.import-" + Filesystem.randomToken();
	try {
		const imported = importer.run(source, temporary, context, guid);
		if (!Filesystem.rename(temporary, artifact)) throw new Error(t(text.couldNotPublishTheAssetCache));
		if (!writeJson(record, imported)) throw new Error(t(text.couldNotWriteAssetCacheMetadata));
		return { artifact, imported };
	} finally {
		Filesystem.remove(temporary);
	}
}
