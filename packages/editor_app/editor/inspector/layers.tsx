import { createMemo, createSignal, For, Show } from "solid-js";
import { errorMessage } from "../assets/database";
import { t } from "../i18n";
import type { Element } from "../runtime/nb3d-ui";
import { inspected, runtimeDocument } from "../scene/editor-scene";
import { gameLayers, gameMask, layerName, layerNames, saveLayerNames, sceneLayers, userLayers } from "../scene/layers";
import { text } from "../text";
import { Dropdown } from "../ui/dropdown";
import { Popover } from "../ui/popover";
import { PropertyRow } from "../ui/property-fields";

function EditLayers() {
	let trigger!: Element;
	const [draft, setDraft] = createSignal<Record<string, string>>();
	const [error, setError] = createSignal("");
	return <>
		<button id="edit-layers" title={t(text.editLayers)} aria-label={t(text.editLayers)}
			disabled={Boolean(runtimeDocument())} ref={(element: Element) => { trigger = element; }}
			onClick={() => { setError(""); setDraft({ ...layerNames() }); }}>…</button>
		<Show when={draft()} keyed>{names =>
			<Popover anchor={trigger} dismiss={() => setDraft(undefined)} role="dialog" label={t(text.editLayers)}
				class="layer-settings">{close => <>
				<span>{t(text.editLayers)}</span>
				<div class="layer-names">
					<For each={userLayers}>{index =>
						<div class="row layer-name">
							<span>{index}</span>
							<input id={"layer-name-" + index} aria-label={t(text.unnamedLayer, { index })}
								value={names[index] ?? ""} onInput={event => { names[index] = event.currentTarget.value; }} />
						</div>
					}</For>
				</div>
				<Show when={error()}><span class="editor-error">{error()}</span></Show>
				<div class="row">
					<button onClick={close}>{t(text.cancel)}</button>
					<button id="save-layers" onClick={() => {
						try { saveLayerNames(names); close(); }
						catch (reason) { setError(errorMessage(reason)); }
					}}>{t(text.save)}</button>
				</div>
			</>}</Popover>
		}</Show>
	</>;
}

export function NodeLayerField(props: { node: Node; onEdit: () => void }) {
	const current = () => { inspected()?.layer.track(); return String(props.node.layer); };
	const options = createMemo(() => gameLayers.map(index => ({ value: String(index), label: index + " · " + layerName(index) })));
	return <PropertyRow label={t(text.layer)}>
		<Dropdown label={t(text.layer)} value={current()} options={options()} onChange={value => {
			props.node.layer = Number(value);
			props.onEdit();
		}} />
		<EditLayers />
	</PropertyRow>;
}

export function LayerMaskField(props: { camera: Camera | Light; index?: number; scene?: boolean; onEdit?: () => void }) {
	const [sceneMask, setSceneMask] = createSignal(props.camera.cullingMask);
	const all = props.scene ? -1 : gameMask;
	const id = props.scene ? "scene-layers" : props.camera instanceof Light ? "light-mask-" + props.index : "camera-mask";
	const label = () => t(props.scene ? text.sceneLayers : text.cullingMask);
	const mask = createMemo(() => {
		if (props.scene) return sceneMask();
		if (props.index !== undefined) inspected()?.trackProperty(props.index, "cullingMask");
		return props.camera.cullingMask & all;
	});
	function apply(value: number) {
		props.camera.cullingMask = value;
		if (props.scene) setSceneMask(value);
		props.onEdit?.();
	}
	return <LayerMaskDropdown id={id} label={label()} scene={props.scene} value={mask()} onChange={apply} />;
}

export function LayerMaskDropdown(props: {
	id: string;
	label: string;
	scene?: boolean;
	value: number;
	onChange: (value: number) => void;
}) {
	let trigger!: Element;
	const [open, setOpen] = createSignal(false);
	const layers = props.scene ? sceneLayers : gameLayers;
	const all = props.scene ? -1 : gameMask;
	const mask = () => props.value & all;
	const { id } = props;
	const summary = () => {
		if (mask() === all) return t(text.allLayers);
		if (!mask()) return t(text.noLayers);
		const selected = layers.filter(index => mask() & (1 << index));
		return selected.length === 1 ? layerName(selected[0]) : t(text.visibleLayers, { count: selected.length });
	};
	return <>
		<button id={id} class={props.scene ? "viewport-tool" + (mask() !== all ? " on" : "") : "editor-dropdown-trigger"}
			ref={(node: Element) => { trigger = node; }} aria-label={props.label} aria-haspopup="menu"
			aria-expanded={open()} title={props.label + " · " + summary()} onClick={() => setOpen(true)}>
			<Show when={!props.scene} fallback={"\uF5FD"}>
				<span class="editor-dropdown-value">{summary()}</span><span class="editor-dropdown-arrow">{"\uF0D7"}</span>
			</Show>
		</button>
		<Show when={open()}>
			<Popover anchor={trigger} role="menu" label={props.label} dismiss={() => setOpen(false)} class="layer-menu">
				{() => <>
					<div class="row layer-actions">
						<button id={id + "-none"} onClick={() => props.onChange(0)}>{t(text.noLayers)}</button>
						<button id={id + "-all"} onClick={() => props.onChange(all)}>{t(text.allLayers)}</button>
					</div>
					<For each={layers}>{index => {
						const bit = 1 << index;
						const checked = () => Boolean(mask() & bit);
						return <button id={id + "-" + index} class="editor-dropdown-option layer-option"
							role="menuitemcheckbox" aria-checked={checked()} onClick={() => props.onChange(mask() ^ bit)}>
							<span class="layer-check">{checked() ? "\uF00C" : ""}</span>
							<span>{index + " · " + layerName(index)}</span>
						</button>;
					}}</For>
				</>}
			</Popover>
		</Show>
	</>;
}
