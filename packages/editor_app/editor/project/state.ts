import { batch, createSignal } from "solid-js";
import { assetDirectories, type AssetEntry } from "../assets/database";
import { parentPath } from "../assets/files";
import { modelSubassetKey, type IndexedModelSubasset } from "../../../core/editor/assets/model-info";
import type { AssetReference } from "../assets/reference";
import type { TreeRevealRequest } from "../ui/tree-view";
import { projects } from "./store";

export const [project, setProject] = createSignal(projects.info());
export const [assets, setAssets] = createSignal<readonly AssetEntry[]>(projects.assetEntries());
const [selectedAsset, setSelectedAsset] = createSignal("");
export { selectedAsset };
const [selectedSubasset, setSelectedSubasset] = createSignal<string>();
const [assetReveal, setAssetReveal] = createSignal<TreeRevealRequest>();
export { assetReveal };

export function selectAsset(path: string, subasset?: IndexedModelSubasset) {
	batch(() => {
		setSelectedAsset(path);
		setSelectedSubasset(subasset?.guid);
		setAssetReveal(undefined);
	});
}

export function revealAsset(reference: AssetReference) {
	const path = projects.assetPath(reference);
	if (!path) return false;
	const subasset = projects.modelSubasset(reference);
	const ancestors: string[] = [];
	for (let folder = subasset ? path : parentPath(path); folder; folder = parentPath(folder)) ancestors.push(folder);
	setAssetReveal({ key: subasset ? modelSubassetKey(subasset) : path, ancestors });
	return true;
}

export function selectedModelSubasset() {
	const guid = selectedSubasset();
	return guid ? selectedAssetEntry()?.subassets?.find(item => item.guid === guid) : undefined;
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
