import { t } from "../i18n";
import { createSignal, onCleanup, Show } from "solid-js";
import { registerAssetDrop, type AssetDropFeedback } from "../assets/drag";
import type { AssetEntry } from "../assets/database";
import type { Element } from "../runtime/vibe-ui";

export function AssetDropField(props: {
	typeLabel: string;
	value?: string;
	title?: string;
	accepts: (entry: AssetEntry) => boolean;
	onDrop: (entry: AssetEntry) => void;
	onClear: () => void;
}) {
	const [feedback, setFeedback] = createSignal<AssetDropFeedback>();
	const fieldClass = () => {
		const state = feedback();
		return state ? "asset-drop-field asset-drop-" + state : "asset-drop-field";
	};
	return (
		<div class={fieldClass()}>
			<div class="asset-drop-type-row">
				<div class="asset-drop-type-inset" aria-hidden="true" />
				<div class="asset-drop-type">
					<div class="asset-drop-type-padding" aria-hidden="true" />
					<span>{props.typeLabel}</span>
					<div class="asset-drop-type-padding" aria-hidden="true" />
				</div>
			</div>
			<div class="asset-drop-bar" aria-label={t("acceptResource", { type: props.typeLabel })} ref={(node: Element) => {
				onCleanup(registerAssetDrop(node, {
					accepts: entry => props.accepts(entry),
					drop: entry => props.onDrop(entry),
					feedback: setFeedback,
				}));
			}}>
				<div class={props.value ? "asset-drop-value asset-drop-value-filled" : "asset-drop-value"}
					title={props.title ?? props.value}>
					<Show when={props.value}>
						<div class="asset-drop-value-inset" aria-hidden="true" />
						<span class="asset-drop-value-text">{props.value}</span>
					</Show>
				</div>
				<Show when={props.value}>
					<button class="asset-drop-clear" aria-label={t("clearResource", { type: props.typeLabel })}
						onClick={() => props.onClear()}>×</button>
				</Show>
			</div>
		</div>
	);
}
