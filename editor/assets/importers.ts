import { t } from "../i18n";
import type { JSX } from "solid-js";
import { importScript, type scriptArtifacts } from "../scripts/import";
import { readScriptInfo, type ScriptInfo } from "../scripts/schema";
import type { AssetEntry } from "./database";
import { isRecord, readJson, writeJson } from "./files";
import { audioPreview, meshPreview, scriptPreview, shaderPreview, texturePreview } from "./previews";
import type { shaderSources } from "./slang";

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

interface ShaderInfo {
	kind: "shader";
	entries: number;
}

interface AudioInfo {
	kind: "audio";
	duration: number;
}

export type ImportInfo = TextureInfo | MeshInfo | ShaderInfo | AudioInfo | ScriptInfo;
export interface ImportContext {
	shaders: ReturnType<typeof shaderSources>;
	scriptArtifact: ReturnType<typeof scriptArtifacts>;
}

export interface AssetImporter {
	name: string;
	version: number;
	extension: string;
	preview?(entry: AssetEntry): JSX.Element;
	cacheKey?(context: ImportContext, guid: string, sourceHash: () => string): string;
	run(source: string, output: string, context: ImportContext, guid: string): ImportInfo;
	readInfo(value: unknown): ImportInfo | undefined;
}

const textureImporter: AssetImporter = {
	name: "TextureImporter",
	version: 1,
	extension: "png",
	preview: texturePreview,
	run(source, output) {
		const [width, height] = app.transcodeImagePng(source, output);
		if (!width || !height) throw new Error(t("textureImportFailed"));
		return { kind: "texture", width, height, format: "RGBA8" };
	},
	readInfo(value) {
		if (!isRecord(value) || typeof value.width !== "number" || value.width <= 0 ||
			typeof value.height !== "number" || value.height <= 0 || typeof value.format !== "string") return;
		return { kind: "texture", width: value.width, height: value.height, format: value.format };
	},
};

const objImporter: AssetImporter = {
	name: "MeshImporter",
	version: 2,
	extension: "vmesh",
	preview: meshPreview,
	run(source, output) {
		const [vertices, triangles, subMeshes] = Mesh.importObj(source, output);
		return { kind: "mesh", vertices, triangles, subMeshes };
	},
	readInfo(value) {
		if (!isRecord(value) || value.kind !== "mesh" || typeof value.vertices !== "number" ||
			typeof value.triangles !== "number" || !Number.isSafeInteger(value.triangles) ||
			value.triangles <= 0 || value.vertices !== value.triangles * 3 ||
			typeof value.subMeshes !== "number" || !Number.isSafeInteger(value.subMeshes) ||
			value.subMeshes <= 0 || value.subMeshes > value.triangles) return;
		return { kind: "mesh", vertices: value.vertices, triangles: value.triangles, subMeshes: value.subMeshes };
	},
};

const slangImporter: AssetImporter = {
	name: "SlangImporter",
	version: 2,
	extension: "vshader",
	preview: shaderPreview,
	cacheKey: (context, _guid, sourceHash) => sourceHash() + "-" + context.shaders.fingerprint(),
	run(source, output, context) {
		const shader = context.shaders.compile(source);
		if (!writeJson(output, shader)) throw new Error(t("couldNotWriteTheShaderImportCache"));
		return { kind: "shader", entries: shader.entries.length };
	},
	readInfo(value) {
		if (!isRecord(value) || value.kind !== "shader" || typeof value.entries !== "number" ||
			!Number.isSafeInteger(value.entries) || value.entries < 0) return;
		return { kind: "shader", entries: value.entries };
	},
};

const audioImporter: AssetImporter = {
	name: "AudioImporter",
	version: 1,
	extension: "vaudio",
	preview: audioPreview,
	run(source, output) {
		const duration = AudioClip.probeDuration(source);
		if (duration < 0) throw new Error(t("couldNotDecodeAudio"));
		if (!Filesystem.copyFile(source, output)) throw new Error(t("couldNotWriteTheAudioImportCache"));
		return { kind: "audio", duration };
	},
	readInfo(value) {
		if (isRecord(value) && value.kind === "audio" && typeof value.duration === "number" &&
			Number.isFinite(value.duration) && value.duration >= 0)
			return { kind: "audio", duration: value.duration };
	},
};

const scriptImporter: AssetImporter = {
	name: "ScriptImporter",
	version: 6,
	extension: "vscript",
	preview: scriptPreview,
	cacheKey: (context, guid) => context.scriptArtifact(guid).hash,
	run: (_source, output, context, guid) => importScript(context.scriptArtifact(guid), output),
	readInfo: readScriptInfo,
};

const importers = new Map([
	["png", textureImporter],
	["bmp", textureImporter],
	["obj", objImporter],
	["slang", slangImporter],
	["wav", audioImporter],
	["ogg", audioImporter],
	["ts", scriptImporter],
]);

export function importerFor(path: string) {
	if (path.toLowerCase().endsWith(".d.ts")) return;
	const dot = path.lastIndexOf(".");
	return dot > path.lastIndexOf("/") ? importers.get(path.slice(dot + 1).toLowerCase()) : undefined;
}

export function importAsset(importer: AssetImporter, source: string, cache: string, context: ImportContext, guid: string) {
	const sourceHash = () => {
		const hash = Filesystem.contentHash(source);
		if (!hash) throw new Error(t("couldNotReadAsset"));
		return hash;
	};
	const fingerprint = importer.cacheKey?.(context, guid, sourceHash) ?? sourceHash();
	const kind = Filesystem.pathKind(cache);
	if (kind !== "directory" && (kind !== "missing" || !Filesystem.createDirectory(cache, true)))
		throw new Error(t("assetCacheDirectoryUnavailable"));
	const key = `${cache}/${importer.version}-${fingerprint}`;
	const artifact = `${key}.${importer.extension}`;
	const record = key + ".json";
	const cached = Filesystem.pathKind(artifact) === "file" && importer.readInfo(readJson(record));
	if (cached) return { artifact, imported: cached };

	const temporary = cache + "/.import-" + Filesystem.randomToken();
	try {
		const imported = importer.run(source, temporary, context, guid);
		if (!Filesystem.rename(temporary, artifact)) throw new Error(t("couldNotPublishTheAssetCache"));
		if (!writeJson(record, imported)) throw new Error(t("couldNotWriteAssetCacheMetadata"));
		return { artifact, imported };
	} finally {
		Filesystem.remove(temporary);
	}
}
