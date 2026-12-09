import { isRecord, readJson, writeJson } from "./files";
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

export type ImportInfo = TextureInfo | MeshInfo | ShaderInfo;
type ImportContext = ReturnType<typeof shaderSources>;

export interface AssetImporter {
	name: string;
	version: number;
	extension: string;
	fingerprint?(context: ImportContext): string;
	run(source: string, output: string, context: ImportContext): ImportInfo;
	readInfo(value: unknown): ImportInfo | undefined;
}

const textureImporter: AssetImporter = {
	name: "TextureImporter",
	version: 1,
	extension: "png",
	run(source, output) {
		const [width, height] = app.transcodeImagePng(source, output);
		if (!width || !height) throw new Error("无法解码贴图或写入导入缓存");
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
	version: 1,
	extension: "vshader",
	fingerprint: context => context.fingerprint(),
	run(source, output, context) {
		const shader = context.compile(source);
		if (!writeJson(output, shader)) throw new Error("无法写入 shader 导入缓存");
		return { kind: "shader", entries: shader.entries.length };
	},
	readInfo(value) {
		if (!isRecord(value) || value.kind !== "shader" || typeof value.entries !== "number" ||
			!Number.isSafeInteger(value.entries) || value.entries < 0) return;
		return { kind: "shader", entries: value.entries };
	},
};

const importers = new Map([
	["png", textureImporter],
	["bmp", textureImporter],
	["obj", objImporter],
	["slang", slangImporter],
]);

export function importerFor(path: string) {
	const dot = path.lastIndexOf(".");
	return dot > path.lastIndexOf("/") ? importers.get(path.slice(dot + 1).toLowerCase()) : undefined;
}

export function importAsset(importer: AssetImporter, source: string, cache: string, context: ImportContext) {
	const hash = Filesystem.contentHash(source);
	if (!hash) throw new Error("无法读取资源");
	const kind = Filesystem.pathKind(cache);
	if (kind !== "directory" && (kind !== "missing" || !Filesystem.createDirectory(cache, true)))
		throw new Error("资源缓存目录不可用");
	const fingerprint = importer.fingerprint?.(context);
	const key = `${cache}/${importer.version}-${hash}${fingerprint ? "-" + fingerprint : ""}`;
	const artifact = `${key}.${importer.extension}`;
	const record = key + ".json";
	const cached = Filesystem.pathKind(artifact) === "file" && importer.readInfo(readJson(record));
	if (cached) return { artifact, imported: cached };

	const temporary = cache + "/.import-" + Filesystem.randomToken();
	try {
		const imported = importer.run(source, temporary, context);
		if (!Filesystem.rename(temporary, artifact)) throw new Error("无法发布资源缓存");
		if (!writeJson(record, imported)) throw new Error("无法写入资源缓存信息");
		return { artifact, imported };
	} finally {
		Filesystem.remove(temporary);
	}
}
