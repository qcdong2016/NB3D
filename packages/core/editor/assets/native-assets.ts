import type { JSX } from "solid-js";
import type { AssetEntry } from "./database";
import { registerAssetResource } from "./importers";

export interface NativeAsset extends Resource {
	load(path: string): boolean;
	save(path: string): boolean;
}

export interface NativeAssetType {
	generated?: boolean;
	name: string;
	title: string;
	suffix: string;
	importer: string;
	resource: new () => NativeAsset;
	inspect(props: { entry: AssetEntry; save(value: NativeAsset): boolean }): JSX.Element;
}

export const nativeAssetTypes: NativeAssetType[] = [];

export function registerNativeAsset(asset: NativeAssetType) {
	nativeAssetTypes.push(asset);
	registerAssetResource(asset.importer, entry => ({
		type: asset.resource,
		load: () => ({ value: entry.nativeAsset, error: entry.error }),
	}));
}

export function nativeAssetType(path: string) {
	return nativeAssetTypes.find(type => path.toLowerCase().endsWith(type.suffix));
}
