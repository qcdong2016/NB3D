import { t } from "../i18n";
import type { JSX } from "solid-js";
import { importScript, type scriptArtifacts } from "../scripts/import";
import { readScriptInfo, type ScriptInfo } from "../scripts/schema";
import type { AssetEntry } from "./database";
import { isRecord, readJson, writeJson } from "./files";
import { scriptPreview, texturePreview } from "./previews";
import { objImporter } from "../../../import_obj/editor/importer";
import { slangImporter } from "../../../import_slang/editor/importer";
import { audioImporter } from "../../../audio/editor/importer";
import type { shaderSources } from "../../../import_slang/editor/slang";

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
