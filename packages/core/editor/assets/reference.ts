import { isGuid } from "./meta";
import type { AssetEntry } from "./database";
import type { IndexedModelSubasset } from "./model-info";

const fileTypes: Readonly<Partial<Record<NonNullable<AssetEntry["imported"]>["kind"], string>>> = {
	texture: "Texture2D", mesh: "Mesh", audio: "AudioClip",
};
const subassetTypes: Readonly<Partial<Record<IndexedModelSubasset["kind"], string>>> = {
	texture: "Texture2D", mesh: "Mesh", material: "StandardMaterial", clip: "AnimationClip", skeleton: "Skeleton",
};

export function assetObjectType(entry: AssetEntry, subasset?: IndexedModelSubasset) {
	return subasset ? subassetTypes[subasset.kind] : entry.material ? "StandardMaterial" :
		entry.imported && fileTypes[entry.imported.kind];
}

export type AssetReference = `uid://${string}` | `res://${string}`;

type ParsedReference = { kind: "uid"; uid: string } | { kind: "path"; path: string };

function isResourcePath(path: string) {
	const parts = path.split("/");
	return (parts[0] === "Assets" || parts[0] === "Internal") && parts.length >= 2 &&
		parts.every(part => part && part !== "." && part !== ".." && !/[\\:\x00-\x1f]/.test(part));
}

export function parseAssetReference(reference: string): ParsedReference | undefined {
	const separator = reference.indexOf(":");
	if (separator < 0 || reference.slice(separator + 1, separator + 3) !== "//") return;
	const value = reference.slice(separator + 3);
	switch (reference.slice(0, separator)) {
		case "uid": return isGuid(value) ? { kind: "uid", uid: value } : undefined;
		case "res": return isResourcePath(value) ? { kind: "path", path: value } : undefined;
	}
}

export function isAssetReference(value: unknown): value is AssetReference {
	return typeof value === "string" && Boolean(parseAssetReference(value));
}

export function assetReference(entry: { guid?: string; path: string }): AssetReference {
	return entry.guid ? `uid://${entry.guid}` : `res://${entry.path}`;
}

export function subassetReference(asset: { guid: string }): AssetReference {
	return `uid://${asset.guid}`;
}
