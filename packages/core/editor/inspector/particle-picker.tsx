import { createMemo, createSignal, For, Show } from "solid-js";
import { t } from "../../../editor_app/editor/i18n";
import { Checker, ColorSurface, hex, parseHex, toHsv, toRgb, type RGBA } from "../../../editor_app/editor/ui/color-field";
import { NumberInput } from "../../../editor_app/editor/ui/property-fields";

const percent = (value: number) => value * 100 + "%";
const colors = ["#b54442", "#588444", "#3c77a9", "#55565a"];
const [custom, setCustom] = createSignal<string[]>([]);
const presets = ["#ffffff", "#111722", "#f4563b", "#ffbc51", "#79dcab", "#4bc7ff", "#827bf1", "#dc74bc"];

export function ParticlePicker(props: { read: () => RGBA; opacity: boolean; write: (color: RGBA) => void }) {
	const [hue, setHue] = createSignal(0);
	const [draft, setDraft] = createSignal<string>();
	const before = hex(props.read());
	const hsv = createMemo(() => toHsv(props.read(), hue()));
	const rgb = () => hex(props.read());
	const change = (i: number, value: number) => {
		const next: RGBA = [...props.read()];
		next[i] = value;
		props.write(next);
	};
	const commit = (value: string) => {
		const next = parseHex(value, props.read()[3], false);
		if (next) props.write(next);
		setDraft(undefined);
	};
	return <div class="particle-picker">
		<ColorSurface class="particle-hue" label={t({ cn: "色相", en: "Hue" })} pick={(_, h) => {
			if (props.opacity) return;
			setHue(h);
			props.write(toRgb([h, hsv()[1], hsv()[2], hsv()[3]]));
		}}>
			<div class="color-gradient" style={{ "background-gradient": "vertical #ff0000 #ffff00 #00ff00 #00ffff #0000ff #ff00ff #ff0000" }} />
			<div class="particle-cross" style={{ top: percent(hsv()[0]) }} />
		</ColorSurface>
		<ColorSurface class="particle-sv" label={t({ cn: "饱和度与明度", en: "Saturation and value" })} pick={(x, y) => {
			if (!props.opacity) props.write(toRgb([hsv()[0], x, 1 - y, hsv()[3]]));
		}}>
			<div class="color-gradient" style={{ "background-gradient": "horizontal #ffffff " + hex(toRgb([hsv()[0], 1, 1, 1])) }} />
			<div class="color-gradient color-value-gradient" />
			<div class="color-plane-marker" style={{ left: percent(hsv()[1]), top: percent(1 - hsv()[2]) }} />
		</ColorSurface>
		<ColorSurface class="particle-alpha" label={t({ cn: "不透明度", en: "Opacity" })} pick={(_, y) => change(3, 1 - y)}>
			<Checker />
			<div class="color-gradient" style={{ "background-gradient": "vertical " + rgb() + " " + rgb() + "00" }} />
			<div class="particle-cross" style={{ top: percent(1 - props.read()[3]) }} />
		</ColorSurface>
		<div class="particle-channels">
			<For each={["R", "G", "B", "A"]}>{(name, i) =>
				<div class="particle-channel">
					<span class="particle-letter" style={{ "background-color": colors[i()] }}>{name}</span>
					<ColorSurface class="particle-slider" label={name} pick={x => {
						if (i() === 3 || !props.opacity) change(i(), x);
					}}>
						<div class="particle-slider-line" />
						<div class="particle-knob" style={{ left: percent(props.read()[i()]) }} />
					</ColorSurface>
					<NumberInput label={name} range={[0, 255]} step={1} read={() => Math.round(props.read()[i()] * 255)}
						write={v => { if (props.opacity && i() < 3) return false; change(i(), v / 255); return true; }} />
				</div>
			}</For>
			<div class="particle-channel">
				<div class="particle-history">
					<div style={{ width: "22px", "background-color": before }} />
					<div style={{ width: "22px", "background-color": rgb() }} />
				</div>
				<Show when={!props.opacity} fallback={<span>{t({ cn: "不透明度", en: "Opacity" })}</span>}>
					<span>Hex</span>
					<input class="editor-detail-input" aria-label="Hex" value={draft() ?? rgb()}
						onInput={e => setDraft(e.currentTarget.value)} onChange={e => commit(e.currentTarget.value)}
						onBlur={e => { if (draft() !== undefined) commit(e.currentTarget.value); }} />
				</Show>
			</div>
			<div class="particle-channel">
				<For each={[...presets, ...custom()]}>{color =>
					<button class="particle-chip" aria-label={color} disabled={props.opacity} style={{ "background-color": color }}
						onClick={() => props.write(parseHex(color, props.read()[3], false)!)} />
				}</For>
				<button class="particle-chip" disabled={props.opacity} onClick={() => setCustom([...custom().slice(-1), rgb()])}>+</button>
			</div>
		</div>
	</div>;
}
