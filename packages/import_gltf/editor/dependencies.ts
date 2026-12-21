import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import { isRecord } from "../../editor_app/editor/assets/files";
import { t } from "../../editor_app/editor/i18n";
import { text } from "./text";

function sourceJson(path: string): unknown {
	if (!/\.glb$/i.test(path)) return JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
	const file = openSync(path, "r");
	try {
		const header = new Uint8Array(20);
		const view = new DataView(header.buffer);
		const decoder = new TextDecoder();
		if (readSync(file, header, 0, header.length, 0) !== header.length ||
			decoder.decode(header.subarray(0, 4)) !== "glTF" || view.getUint32(4, true) !== 2 ||
			decoder.decode(header.subarray(16, 20)) !== "JSON") throw new Error(t(text.invalidGltf));
		const length = view.getUint32(12, true);
		if (!length || length > Math.min(view.getUint32(8, true) - 20, 64 * 1024 * 1024))
			throw new Error(t(text.invalidGltf));
		const json = new Uint8Array(length);
		if (readSync(file, json, 0, length, 20) !== length) throw new Error(t(text.invalidGltf));
		return JSON.parse(decoder.decode(json));
	} finally {
		closeSync(file);
	}
}

export function gltfDependencies(source: string) {
	const json = sourceJson(source);
	if (!isRecord(json)) throw new Error(t(text.invalidGltf));
	const paths = new Set<string>();
	for (const input of [json.buffers, json.images].flatMap(items => Array.isArray(items) ? items : [])) {
		if (!isRecord(input) || input.uri === undefined) continue;
		const uri = input.uri;
		if (typeof uri !== "string") throw new Error(t(text.invalidGltf));
		if (uri.startsWith("data:")) continue;
		const parts = decodeURIComponent(uri).split("/").filter(part => part !== ".");
		if (!parts.length || parts.some(part => !part || part.startsWith(".") || /[\\:?#\x00-\x1f]/.test(part)))
			throw new Error(t(text.unsupportedGltfDependencyPath) + " " + uri);
		paths.add(parts.join("/"));
	}
	return [...paths];
}
