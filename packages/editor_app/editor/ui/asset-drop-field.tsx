import { t } from "../i18n";
import { text } from "../text";
import { batch, createMemo, createSignal, onCleanup, Show } from "solid-js";
import { assetDragFormat, type DraggedAsset } from "../assets/drag";
import { basename } from "../assets/files";
import { modelSubassetName } from "../../../core/editor/assets/model-info";
import type { AssetReference } from "../assets/reference";
import { assets, revealAsset } from "../project/state";
import { projects } from "../project/store";
import { activateDockTab } from "./docking";
import { registerDropTarget, type DropFeedback } from "./drag";
import type { Element } from "../runtime/nb3d-ui";

type FieldProps = {
	typeLabel: string;
	onClear?: () => void;
};

type DropFieldProps = FieldProps & {
	value?: string;
	title?: string;
	onLocate?: () => void;
};

export function AssetDropField(props: FieldProps & {
	reference?: AssetReference | null;
	accepts: (entry: DraggedAsset) => boolean;
	onDrop: (entry: DraggedAsset) => void;
}) {
	const entry = createMemo(() => {
		assets();
		return props.reference ? projects.assetEntry(props.reference) : undefined;
	});
	const label = () => {
		const reference = props.reference;
		if (!reference) return;
		const child = projects.modelSubasset(reference);
		const asset = entry();
		return child ? modelSubassetName(child) : asset ? basename(asset.path) : t(text.missing) + " " + reference;
	};
	const locate = () => {
		const reference = props.reference;
		batch(() => {
			if (!reference || !revealAsset(reference)) return;
			activateDockTab("editor-files");
		});
	};
	return <DropField typeLabel={props.typeLabel} value={label()} title={props.reference ?? undefined}
		onLocate={entry() ? locate : undefined}
		onClear={props.onClear} register={(node, feedback) => registerDropTarget(node, assetDragFormat, {
			resolve: entry => !entry.directory && props.accepts(entry)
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
	const valueClass = () => !props.value ? "asset-drop-value" : props.onLocate
		? "asset-drop-value asset-drop-value-filled asset-drop-value-locatable" : "asset-drop-value asset-drop-value-filled";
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
			<div class="asset-drop-bar" aria-label={t(text.acceptResource, { type: props.typeLabel })} ref={(node: Element) => {
				onCleanup(props.register(node, setFeedback));
			}}>
				<div class={valueClass()} title={props.onLocate ? t(text.doubleClickToLocateReference, { target: props.title ?? props.value ?? "" })
					: props.title ?? props.value} onDblClick={() => { if (props.value) props.onLocate?.(); }}>
					<Show when={props.value}>
						<div class="asset-drop-value-inset" aria-hidden="true" />
						<span class="asset-drop-value-text">{props.value}</span>
					</Show>
				</div>
				<Show when={props.value && props.onClear}>
					<button class="asset-drop-clear" aria-label={t(text.clearResource, { type: props.typeLabel })}
						onClick={() => props.onClear?.()}>×</button>
				</Show>
			</div>
		</div>
	);
}
