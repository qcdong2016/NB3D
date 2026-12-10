import { Show } from "solid-js";
import { importerFor } from "./assets/importers";
import { defaultPreview } from "./assets/previews";
import { selectedAssetEntry } from "./project";

export function AssetDetails() {
	return (
		<Show when={selectedAssetEntry()} keyed>{entry => {
			const importer = entry.directory ? undefined : importerFor(entry.path);
			const preview = importer?.preview ?? defaultPreview;
			return <div class="asset-details" id="asset-details">{preview(entry)}</div>;
		}}</Show>
	);
}
