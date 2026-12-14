import { batch, createSignal } from "solid-js";
import { assetDirectories, type AssetEntry } from "../assets/database";
import { findModelSubasset, type ModelSubassetId } from "../assets/model-info";
import { projects } from "./store";

export const [project, setProject] = createSignal(projects.info());
export const [assets, setAssets] = createSignal<readonly AssetEntry[]>(projects.assetEntries());
const [selectedAsset, setSelectedAsset] = createSignal("");
export { selectedAsset };
const [selectedSubasset, setSelectedSubasset] = createSignal<ModelSubassetId>();

export function selectAsset(path: string, subasset?: ModelSubassetId) {
	batch(() => {
		setSelectedAsset(path);
		setSelectedSubasset(subasset && { kind: subasset.kind, index: subasset.index });
	});
}

export function selectedModelSubasset() {
	const info = selectedAssetEntry()?.imported;
	const selection = selectedSubasset();
	return info?.kind === "model" && selection
		? findModelSubasset(info, selection)
		: undefined;
}
export const [assetError, setAssetError] = createSignal("");
export const [flashingAssets, setFlashingAssets] = createSignal<ReadonlySet<string>>(new Set());

export function selectedAssetEntry() {
	return project() ? assets().find(entry => entry.path === selectedAsset()) : undefined;
}

export function updateProject() {
	const active = projects.info();
	const entries = projects.assetEntries();
	const selection = selectedAsset();
	batch(() => {
		if (active?.root !== project()?.root || (selection && !assetDirectories.some(root => root === selection) &&
			!entries.some(entry => entry.path === selection))) selectAsset("");
		setProject(active);
		setAssets(entries);
		if (selectedSubasset() && !selectedModelSubasset()) setSelectedSubasset(undefined);
		setAssetError("");
	});
}

export function refreshAssets(paths?: readonly string[]) {
	const error = projects.refreshAssets(paths);
	if (error) setAssetError(error);
	else updateProject();
	return !error;
}

export function hasProject() { return Boolean(project()); }
