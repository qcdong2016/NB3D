import type { AssetEntry } from "./database";
import type { IndexedModelSubasset } from "./model-info";
import { assetReference, subassetReference } from "./reference";
import { dragFormat } from "../ui/drag";

export type DraggedAsset = AssetEntry & { subasset?: IndexedModelSubasset };

export const assetDragFormat = dragFormat<DraggedAsset>("application/x-vibe-asset");

export function draggedAssetReference(entry: DraggedAsset) {
	return entry.subasset ? subassetReference(entry.subasset) : assetReference(entry);
}
