import { createMemo, Show } from "solid-js";
import { selectedAssetEntry, selectedModelSubasset } from "../project/state";
import { resourcePreview } from "./previews";

export function AssetPreviewPanel() {
	// Material edits replace the asset entry. Keep its viewport and camera until selection changes.
	const entry = createMemo(selectedAssetEntry, undefined, {
		equals: (previous, next) => previous === next || !!(previous?.material && next?.material &&
			previous.guid === next.guid && previous.path === next.path),
	});
	return <Show when={entry()} keyed>{asset =>
		<Show when={selectedModelSubasset() ?? asset} keyed>{selection => {
			const item = "kind" in selection ? selection : undefined;
			const kind = item?.kind ?? (asset.material ? "material" : asset.imported?.kind);
			return <div class={kind === "mesh" || kind === "material"
				? "asset-preview-content asset-preview-with-mesh" : "asset-preview-content"}>
				{resourcePreview(asset, item)}
			</div>;
		}}</Show>
	}</Show>;
}
