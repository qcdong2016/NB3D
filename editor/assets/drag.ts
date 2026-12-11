import type { AssetEntry } from "./database";
import { dragFormat } from "../ui/drag";

export const assetDragFormat = dragFormat<AssetEntry>("application/x-vibe-asset");
