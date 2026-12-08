import { isRecord, readJson, writeJson } from "./files";

export interface TextureInfo {
	width: number;
	height: number;
	format: string;
}

export interface AssetImporter {
	name: string;
	version: number;
	extension: string;
	run(source: string, output: string): TextureInfo;
}

const textureImporter: AssetImporter = {
	name: "TextureImporter",
	version: 1,
	extension: "png",
	run(source, output) {
		const [width, height] = app.transcodeImagePng(source, output);
		if (!width || !height) throw new Error("无法解码贴图或写入导入缓存");
		return { width, height, format: "RGBA8" };
	},
};

const importers = new Map([
	["png", textureImporter],
	["bmp", textureImporter],
]);

export function importerFor(path: string) {
	const dot = path.lastIndexOf(".");
	return dot > path.lastIndexOf("/") ? importers.get(path.slice(dot + 1).toLowerCase()) : undefined;
}

function textureInfo(value: unknown): value is TextureInfo {
	return isRecord(value) && typeof value.width === "number" && value.width > 0 &&
		typeof value.height === "number" && value.height > 0 && typeof value.format === "string";
}

export function importAsset(importer: AssetImporter, source: string, cache: string) {
	const hash = Filesystem.contentHash(source);
	if (!hash) throw new Error("无法读取资源");
	const kind = Filesystem.pathKind(cache);
	if (kind !== "directory" && (kind !== "missing" || !Filesystem.createDirectory(cache, true)))
		throw new Error("资源缓存目录不可用");
	const key = `${cache}/${importer.version}-${hash}`;
	const artifact = `${key}.${importer.extension}`;
	const record = key + ".json";
	const cached = Filesystem.pathKind(artifact) === "file" && Filesystem.pathKind(record) === "file" && readJson(record);
	if (textureInfo(cached)) return { artifact, imported: cached };

	const temporary = cache + "/.import-" + Filesystem.randomToken();
	try {
		const imported = importer.run(source, temporary);
		if (!Filesystem.rename(temporary, artifact)) throw new Error("无法发布贴图缓存");
		if (!writeJson(record, imported)) throw new Error("无法写入贴图缓存信息");
		return { artifact, imported };
	} finally {
		Filesystem.remove(temporary);
	}
}
