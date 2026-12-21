import { Show, type JSX } from "solid-js";
import type { AssetEntry } from "./database";
import { basename } from "./files";

export function PreviewLayout(props: { entry: AssetEntry; title?: string; type?: string; guid?: string; visual?: JSX.Element; children?: JSX.Element }) {
	return (
		<>
			{props.visual}
			<div class="asset-fields">
				<div class="asset-preview-caption">
					<span>{props.title ?? basename(props.entry.path)}</span>
					<Show when={props.type}><span>{props.type}</span></Show>
				</div>
				{props.children}
				<Show when={props.guid ?? props.entry.guid}>{guid => <span id="asset-guid">{guid()}</span>}</Show>
				<Show when={props.entry.error}><span class="editor-error">{props.entry.error}</span></Show>
			</div>
		</>
	);
}
