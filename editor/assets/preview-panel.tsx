import { Show } from "solid-js";
import { importerFor } from "./importers";
import { defaultPreview } from "./previews";
import { selectedAssetEntry } from "../project/state";

export function AssetPreviewPanel() {
	return (
		<Show when={selectedAssetEntry()} keyed>{entry => {
			const importer = entry.directory ? undefined : importerFor(entry.path);
			const preview = importer?.preview ?? defaultPreview;
			return <div class={entry.imported?.kind === "mesh" ? "asset-preview-content asset-preview-with-mesh" : "asset-preview-content"}>
				{preview(entry)}
			</div>;
		}}</Show>
	);
}
