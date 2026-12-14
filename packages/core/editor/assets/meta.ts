import { t } from "../i18n";
import { isRecord, readJson, writeJson } from "./files";

declare const Bun: { SHA256: { hash(input: string, encoding: "hex"): string } };

export function internalAssetGuid(path: string) {
	const hash = Bun.SHA256.hash("vibe:internal:" + path, "hex");
	return hash.slice(0, 12) + "8" + hash.slice(13, 16) + "8" + hash.slice(17, 32);
}

export function isGuid(value: unknown): value is string {
	return typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
}

function guid() {
	const token = Filesystem.randomToken();
	const variant = ((Number.parseInt(token[16]!, 16) & 3) | 8).toString(16);
	return token.slice(0, 12) + "4" + token.slice(13, 16) + variant + token.slice(17);
}

export function ensureMeta(source: string, importer: string, taken: ReadonlyMap<string, string>) {
	const sidecar = source + ".meta";
	const kind = Filesystem.pathKind(sidecar);
	let previous: Record<string, unknown> = {};
	if (kind !== "missing") {
		if (kind !== "file") throw new Error(t("metaIsNotARegularFile"));
		const value = readJson(sidecar);
		if (!isRecord(value) || value.version !== 1 || !isGuid(value.guid))
			throw new Error(t("invalidMetaVersionOrGuid"));
		previous = value;
	}

	let id = isGuid(previous.guid) ? previous.guid : "";
	if (!id || taken.has(id)) {
		do { id = guid(); } while (taken.has(id));
	}
	if (previous.guid !== id || previous.importer !== importer) {
		if (!writeJson(sidecar, { ...previous, version: 1, guid: id, importer }))
			throw new Error(t("couldNotWriteMeta"));
	}
	return id;
}
