import { Show } from "solid-js";
import { selectedAssetEntry, selectedModelSubasset } from "../project/state";
import { resourcePreview } from "./previews";

export function AssetPreviewPanel() {
	return (
		<Show when={selectedAssetEntry()} keyed>{entry =>
			<Show when={selectedModelSubasset()} keyed fallback={
				<div class={entry.imported?.kind === "mesh" ? "asset-preview-content asset-preview-with-mesh" : "asset-preview-content"}>
					{resourcePreview(entry)}
				</div>
			}>{item => resourcePreview(entry, item)}</Show>
		}</Show>
	);
}
