import { t } from "../i18n";
import { createSignal, onCleanup, Show } from "solid-js";
import { assetDragFormat } from "../assets/drag";
import type { AssetEntry } from "../assets/database";
import { registerDropTarget, type DropFeedback } from "./drag";
import type { Element } from "../runtime/vibe-ui";

type DropFieldProps = {
	typeLabel: string;
	value?: string;
	title?: string;
	onClear: () => void;
};

export function AssetDropField(props: DropFieldProps & {
	accepts: (entry: AssetEntry) => boolean;
	onDrop: (entry: AssetEntry) => void;
}) {
	return <DropField typeLabel={props.typeLabel} value={props.value} title={props.title}
		onClear={props.onClear} register={(node, feedback) => registerDropTarget(node, assetDragFormat, {
			resolve: entry => (entry.imported || entry.material) && props.accepts(entry)
				? { action: "link", run: () => props.onDrop(entry) } : undefined,
			feedback,
		})} />;
}

export function DropField(props: DropFieldProps & {
	register: (node: Element, feedback: (state: DropFeedback) => void) => () => void;
}) {
	const [feedback, setFeedback] = createSignal<DropFeedback>();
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
				onCleanup(props.register(node, setFeedback));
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
