import { t } from "../i18n";
import { createSignal, For, Show, type JSX } from "solid-js";
import { Popover } from "./popover";
import type { Element, PointerEvent } from "../runtime/vibe-ui";
import { NumberInput, PropertyRow } from "./property-fields";

type RGBA = [number, number, number, number];
type HSVA = [number, number, number, number];

const unit = (n: number) => Math.min(1, Math.max(0, n));
const percent = (n: number) => n * 100 + "%";
const byte = (n: number) => Math.round(unit(n) * 255);
const hexByte = (n: number) => byte(n).toString(16).padStart(2, "0").toUpperCase();
const hex = (color: RGBA, alpha = false) => "#" + color.slice(0, alpha ? 4 : 3).map(hexByte).join("");
const strips = Array.from({ length: 36 }, (_, index) => index);

function toRgb([h, s, v, a]: HSVA): RGBA {
	const channel = (offset: number) => {
		const sector = (h * 6 + offset) % 6;
		return v * (1 - s * Math.max(0, Math.min(sector, 4 - sector, 1)));
	};
	return [channel(5), channel(3), channel(1), a];
}

function toHsv([r, g, b, a]: RGBA, previousHue = 0): HSVA {
	const v = Math.max(r, g, b);
	const delta = v - Math.min(r, g, b);
	if (!delta) return [previousHue, 0, v, a];
	const sector = v === r ? (g - b) / delta : v === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
	return [(sector / 6 + 1) % 1, delta / v, v, a];
}

function parseHex(input: string, alpha: number, allowAlpha: boolean): RGBA | undefined {
	let digits = input.trim().replace(/^#/, "");
	if (!/^(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(digits)) return;
	if (digits.length === 3 || digits.length === 4) digits = [...digits].map(digit => digit.repeat(2)).join("");
	if (!allowAlpha && digits.length === 8) return;
	const value = (i: number) => Number.parseInt(digits.slice(i, i + 2), 16) / 255;
	return [value(0), value(2), value(4), digits.length === 8 ? value(6) : alpha];
}

function Checker() {
	const columns = Array.from({ length: 32 }, (_, index) => index);
	return <div class="color-checker" aria-hidden="true">
		<For each={[0, 1]}>{row => <div class="color-checker-row">
			<For each={columns}>{column => <div class={(row + column) % 2 ? "color-checker-dark" : "color-checker-light"} />}</For>
		</div>}</For>
	</div>;
}

function Swatch(props: { color: RGBA; alpha?: boolean }) {
	return <div class="color-swatch" aria-hidden="true">
		<Show when={props.alpha}><Checker /></Show>
		<div class="color-swatch-fill" style={{ "background-color": hex(props.color, props.alpha) }} />
	</div>;
}

function ColorSurface(props: {
	label: string;
	kind?: "plane" | "hue" | "alpha";
	pick: (x: number, y: number) => void;
	children: JSX.Element;
}) {
	let node!: Element;
	let pointer: number | undefined;
	function sample(event: PointerEvent) {
		const box = node.getBoundingClientRect();
		if (!box.width || !box.height) return;
		props.pick(unit((event.clientX - box.left) / box.width), unit((event.clientY - box.top) / box.height));
	}
	return <div class={props.kind === "plane" ? "color-surface color-plane" : "color-surface color-track"}
		aria-label={props.label} ref={(element: Element) => { node = element; }}
		onPointerDown={(event: PointerEvent) => {
			if (event.button !== 0) return;
			event.preventDefault();
			node.focus();
			pointer = event.pointerId;
			node.setPointerCapture(pointer);
			sample(event);
		}}
		onPointerMove={(event: PointerEvent) => { if (pointer === event.pointerId) sample(event); }}
		onPointerUp={(event: PointerEvent) => {
			if (pointer !== event.pointerId) return;
			sample(event);
			node.releasePointerCapture(pointer);
			pointer = undefined;
		}}
		onPointerCancel={() => { pointer = undefined; }}>
		{props.children}
	</div>;
}

function ColorDialog(props: {
	anchor: Element;
	label: string;
	initial: RGBA;
	alpha?: boolean;
	write: (color: RGBA) => boolean;
	error?: string;
	close: () => void;
}) {
	const [draft, setDraft] = createSignal(toHsv(props.initial));
	const rgb = () => toRgb(draft());
	const [text, setText] = createSignal(hex(props.initial, props.alpha));
	const [error, setError] = createSignal<"hex" | "save">();
	const [edited, setEdited] = createSignal(false);
	let hexInput!: Element;

	function update(value: HSVA) {
		setDraft(value);
		setText(hex(toRgb(value), props.alpha));
		setEdited(false);
		setError(undefined);
	}

	function commitHex(input: { value: string }) {
		if (!edited()) return true;
		const color = parseHex(input.value, draft()[3], Boolean(props.alpha));
		if (!color) {
			setError("hex");
			return false;
		}
		update(toHsv(color, draft()[0]));
		input.value = text();
		return true;
	}

	function apply(close: () => void) {
		if (edited() && !commitHex({ value: text() })) return;
		const color = rgb();
		if (color.every((channel, i) => Math.abs(channel - props.initial[i]) < 1e-9) || props.write(color)) close();
		else setError("save");
	}

	return <Popover anchor={props.anchor} dismiss={props.close} class="color-dialog" role="dialog" label={props.label}
		initialFocus={() => hexInput}>
		{close => <>
			<div class="scene-dialog-title">{props.label}</div>
			<div class="color-dialog-content">
				<ColorSurface label={t("saturationAndValue")} kind="plane" pick={(s, y) => update([draft()[0], s, 1 - y, draft()[3]])}>
					<div class="color-plane-base" style={{ "background-color": hex(toRgb([draft()[0], 1, 1, 1])) }} />
					<div class="color-strips color-strips-horizontal">
						<For each={strips}>{i => <div style={{ "background-color": "#FFFFFF" + hexByte(1 - i / (strips.length - 1)) }} />}</For>
					</div>
					<div class="color-strips color-strips-vertical">
						<For each={strips}>{i => <div style={{ "background-color": "#000000" + hexByte(i / (strips.length - 1)) }} />}</For>
					</div>
					<div class="color-plane-marker" style={{ left: percent(draft()[1]), top: percent(1 - draft()[2]) }} />
				</ColorSurface>
				<ColorSurface label={t("hue")} kind="hue" pick={h => update([h, draft()[1], draft()[2], draft()[3]])}>
					<div class="color-strips color-strips-horizontal">
						<For each={strips}>{i => <div style={{ "background-color": hex(toRgb([i / strips.length, 1, 1, 1])) }} />}</For>
					</div>
					<div class="color-track-marker" style={{ left: percent(draft()[0]) }} />
				</ColorSurface>
				<Show when={props.alpha}>
					<ColorSurface label={t("opacity")} kind="alpha" pick={a => update([draft()[0], draft()[1], draft()[2], a])}>
						<Checker />
						<div class="color-strips color-strips-horizontal">
							<For each={strips}>{i => <div style={{ "background-color": hex(rgb()) + hexByte(i / (strips.length - 1)) }} />}</For>
						</div>
						<div class="color-track-marker" style={{ left: percent(draft()[3]) }} />
					</ColorSurface>
				</Show>
				<div class="row color-values">
					<Swatch color={rgb()} alpha={props.alpha} />
					<input id="editor-color-hex" class={error() === "hex" ? "editor-detail-input editor-invalid" : "editor-detail-input"}
						aria-label={t("hexColor")} value={text()} ref={(element: Element) => { hexInput = element; }} onInput={event => {
							setText(event.currentTarget.value);
							setEdited(true);
							setError(undefined);
						}} onChange={event => commitHex(event.currentTarget)} onBlur={event => commitHex(event.currentTarget)} />
				</div>
				<div class="row color-channels">
					<For each={props.alpha ? ["R", "G", "B", "A %"] : ["R", "G", "B"]}>{(label, index) => (
						<div class="row color-channel">
							<span>{label}</span>
							<NumberInput label={label} read={() => index() === 3 ? Math.round(draft()[3] * 100) : byte(rgb()[index()])}
								write={number => {
									const limit = index() === 3 ? 100 : 255;
									if (number < 0 || number > limit) return false;
									const next = rgb();
									next[index()] = number / limit;
									update(toHsv(next, draft()[0]));
									return true;
								}} />
						</div>
					)}</For>
				</div>
				<Show when={error()}>
					<span class="editor-error" role="alert">{error() === "hex" ? t("invalidHexColor") : props.error || t("couldNotSaveColor")}</span>
				</Show>
			</div>
			<div class="row scene-dialog-actions">
				<button onClick={close}>{t("cancel")}</button>
				<button id="editor-color-apply" class="primary-action" onClick={() => apply(close)}>{t("apply")}</button>
			</div>
		</>}
	</Popover>;
}

export function ColorField(props: {
	label: string;
	read: () => RGBA;
	write: (color: RGBA) => boolean;
	alpha?: boolean;
	error?: string;
}) {
	const [original, setOriginal] = createSignal<RGBA>();
	let trigger!: Element;
	return <PropertyRow label={props.label}>
		<button class="color-field-button" aria-label={t("editColor", { label: props.label })} aria-haspopup="dialog" aria-expanded={original() ? "true" : "false"}
			ref={(element: Element) => { trigger = element; }} onClick={() => setOriginal(props.read())}>
			<Swatch color={props.read()} alpha={props.alpha} />
			<span>{hex(props.read(), props.alpha)}</span>
		</button>
		<Show when={original()} keyed>{color => (
			<ColorDialog anchor={trigger} label={props.label} initial={color} alpha={props.alpha}
				write={props.write} error={props.error} close={() => setOriginal(undefined)} />
		)}</Show>
	</PropertyRow>;
}
