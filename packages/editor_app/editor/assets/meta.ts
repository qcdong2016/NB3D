import { t } from "../i18n";
import { text } from "../text";
import { isRecord, readJson, writeJson } from "./files";
import type { ModelSubassetWithGuid, ModelSubasset } from "../../../core/editor/assets/model-info";

declare const Bun: { SHA256: { hash(input: string, encoding: "hex"): string } };

export function internalAssetGuid(path: string, source: string) {
	const { guid } = readMeta(source + ".meta");
	if (isGuid(guid)) return guid;
	// Shared assets without sidecars retain their deterministic IDs.
	const hash = Bun.SHA256.hash("nb3d:internal:" + path, "hex");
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

function readMeta(sidecar: string) {
	const kind = Filesystem.pathKind(sidecar);
	if (kind === "missing") return {};
	if (kind !== "file") throw new Error(t(text.metaIsNotARegularFile));
	const value = readJson(sidecar);
	if (!isRecord(value) || value.version !== 1 || !isGuid(value.guid))
		throw new Error(t(text.invalidMetaVersionOrGuid));
	return value;
}

export function ensureMeta(source: string, importer: string, taken: ReadonlyMap<string, string>) {
	const sidecar = source + ".meta";
	const previous = readMeta(sidecar);
	let id = isGuid(previous.guid) ? previous.guid : "";
	if (!id || taken.has(id)) {
		do { id = guid(); } while (taken.has(id));
	}
	if (previous.guid !== id || previous.importer !== importer) {
		const subassets = previous.guid === id ? previous.subassets : undefined;
		if (!writeJson(sidecar, { ...previous, version: 1, guid: id, importer, subassets }))
			throw new Error(t(text.couldNotWriteMeta));
	}
	return id;
}

const subassetTypes = {
	prefab: "Prefab", skeleton: "Skeleton",
	mesh: "Mesh", material: "StandardMaterial", texture: "Texture2D", clip: "AnimationClip",
} as const satisfies Record<ModelSubasset["kind"], string>;
type SubassetType = typeof subassetTypes[keyof typeof subassetTypes];
type SubassetIdentity = { name: string } | { sourceId: string };
type SubassetRecord = SubassetIdentity & { type: SubassetType; occurrence: number; uuid: string };
export type SubassetMeta = Record<string, SubassetRecord>;

function identityKey(type: SubassetType, identity: SubassetIdentity, occurrence: number) {
	return JSON.stringify("name" in identity
		? [type, "name", identity.name, occurrence] : [type, "source", identity.sourceId, occurrence]);
}

function resourceType(kind: unknown) {
	return typeof kind === "string" && Object.hasOwn(subassetTypes, kind)
		? subassetTypes[kind as keyof typeof subassetTypes] : undefined;
}

function readSubassetRecords(stored: Record<string, unknown>) {
	const records = new Map<string, SubassetRecord>();
	function add(type: SubassetType, value: unknown) {
		if (!isRecord(value)) return;
		const { name, sourceId, occurrence, uuid } = value;
		if (!isGuid(uuid) || typeof occurrence !== "number" || !Number.isSafeInteger(occurrence) || occurrence < 0) return;
		const identity = typeof name === "string" && name ? { name }
			: typeof sourceId === "string" ? { sourceId } : undefined;
		if (identity) records.set(identityKey(type, identity, occurrence), { ...identity, type, occurrence, uuid });
	}
	const types: readonly unknown[] = Object.values(subassetTypes);
	for (const [key, value] of Object.entries(stored)) {
		if (isRecord(value)) {
			if (types.includes(value.type)) add(value.type as SubassetType, value);
			else {
				const type = resourceType(key);
				// Preserve UUIDs in sidecars that grouped records by kind.
				if (type) for (const record of Object.values(value)) add(type, record);
			}
			continue;
		}
		// Preserve UUIDs in sidecars that stored only an ID under a tuple key.
		if (!isGuid(value) || !key.startsWith("[")) continue;
		let tuple: unknown;
		try { tuple = JSON.parse(key); } catch { continue; }
		if (!Array.isArray(tuple) || tuple.length !== 4) continue;
		const [kind, field, label, occurrence] = tuple;
		const type = resourceType(kind);
		if (type && field === "name") add(type, { name: label, occurrence, uuid: value });
		if (type && field === "source") add(type, { sourceId: label, occurrence, uuid: value });
	}
	return records;
}

function nameSubassetRecords(records: Iterable<SubassetRecord>) {
	const list = [...records];
	// Reserve authored names before generating keys such as "Body (1)".
	const authored = new Set(list.flatMap(record => "name" in record ? [record.name] : []));
	const used = new Set(authored);
	return Object.fromEntries(list.map(record => {
		if ("name" in record && !record.occurrence && authored.delete(record.name)) return [record.name, record];
		const base = "name" in record ? record.name : "@source/" + record.sourceId;
		let suffix = record.occurrence;
		let key = suffix ? `${base} (${suffix})` : base;
		while (used.has(key)) key = `${base} (${++suffix})`;
		used.add(key);
		return [key, record];
	}));
}

export function subassetUuids(metadata: SubassetMeta = {}) {
	return Object.values(metadata).map(record => record.uuid);
}

export function ensureSubassetGuids(source: string, items: readonly ModelSubasset[], taken: ReadonlyMap<string, string>) {
	const sidecar = source + ".meta";
	const previous = readMeta(sidecar);
	const stored = isRecord(previous.subassets) ? previous.subassets : {};
	const indexed: ModelSubassetWithGuid[] = [];
	const claimed = new Set<string>();
	function claim(existing = "") {
		let id = existing;
		if (!id || id === previous.guid || taken.has(id) || claimed.has(id)) {
			do { id = guid(); } while (id === previous.guid || taken.has(id) || claimed.has(id));
		}
		claimed.add(id);
		return id;
	}
	// Preserve removed entries so a later reimport can restore their references.
	const records = readSubassetRecords(stored);
	for (const record of records.values()) record.uuid = claim(record.uuid);
	const occurrences = new Map<string, number>();
	for (const item of items) {
		const type = subassetTypes[item.kind];
		const { name, sourceId } = item.data;
		// A model's single prefab follows the source file across renames.
		const identity = name && item.kind !== "prefab" ? { name } : { sourceId: sourceId ?? String(item.index) };
		const base = identityKey(type, identity, 0);
		const occurrence = occurrences.get(base) ?? 0;
		occurrences.set(base, occurrence + 1);
		const key = identityKey(type, identity, occurrence);
		const uuid = records.get(key)?.uuid ?? claim();
		records.set(key, { ...identity, type, occurrence, uuid });
		indexed.push({ ...item, guid: uuid });
	}
	const subassets = nameSubassetRecords(records.values());
	if (JSON.stringify(previous.subassets) !== JSON.stringify(subassets) &&
		!writeJson(sidecar, { ...previous, subassets })) throw new Error(t(text.couldNotWriteMeta));
	return { metadata: subassets, indexed };
}
