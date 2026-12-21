import { createSignal, For, Show } from "solid-js";
import { t, type Message } from "../../../editor_app/editor/i18n";
import type { Element } from "../../../editor_app/editor/runtime/vibe-ui";
import { ColorField } from "../../../editor_app/editor/ui/color-field";
import { Popover } from "../../../editor_app/editor/ui/popover";
import { NumberInput, PropertyRow } from "../../../editor_app/editor/ui/property-fields";
import { ParticleTrack } from "./particle-track";
import type { InspectorSectionProps } from "../../../editor_app/editor/inspector/sections";

type Parameter = Pick<InspectorSectionProps, "read" | "write"> & { name: string; label: string };

const numeric = [
	{ cn: "常量", en: "Constant" }, { cn: "曲线", en: "Curve" },
	{ cn: "双曲线", en: "Two curves" }, { cn: "双常量", en: "Two constants" },
];
const colors = [
	{ cn: "颜色", en: "Color" }, { cn: "渐变", en: "Gradient" }, { cn: "双色", en: "Two colors" },
	{ cn: "双渐变", en: "Two gradients" }, { cn: "随机颜色", en: "Random color" },
];
export const variations: Record<string, string> = {
	lifetime: "lifetimeRandom", startSize: "sizeRandom", startSpeed: "speedRandom", startRotation: "rotationRandom",
};

function ModeMenu(props: { options: Message[]; value: number; choose: (mode: number) => void }) {
	const [open, show] = createSignal(false);
	let anchor!: Element;
	return <>
		<button class="particle-menu" aria-label={t(props.options[props.value])} ref={(node: Element) => { anchor = node; }}
			onClick={() => show(true)}>{"\uF107"}</button>
		<Show when={open()}>
			<Popover anchor={anchor} dismiss={() => show(false)} role="listbox" label={t(props.options[props.value])}
				class="particle-options">
				{close => <For each={props.options}>{(option, i) =>
					<button class="editor-dropdown-option" onClick={() => { close(); props.choose(i()); }}>
						{(i() === props.value ? "✓  " : "    ") + t(option)}
					</button>
				}</For>}
			</Popover>
		</Show>
	</>;
}

export function BirthParameter(props: Parameter) {
	const color = props.name === "initialColor";
	const field = props.name + "Mode";
	const spread = variations[props.name];
	const mode = () => {
		const n = Number(props.read(field));
		return n >= 0 && n < (color ? colors : numeric).length ? n : (props.read(spread) ? 3 : 0);
	};
	const pair = () => mode() === 2 || mode() === 3;
	const curve = () => color ? [1, 3, 4].includes(mode()) : [1, 2].includes(mode());
	function constant(side: string) {
		const value = Number(props.read(props.name));
		if (!pair()) return value;
		return value + (side === "Min" ? -1 : 1) * Number(props.read(spread));
	}
	function update(side: string, value: number) {
		if (!pair()) return props.write(props.name, value);
		const a = side === "Min" ? value : constant("Min");
		const b = side === "Max" ? value : constant("Max");
		return props.write(props.name, (a + b) / 2) && props.write(spread, (b - a) / 2);
	}
	function choose(next: number) {
		if (next === mode()) return;
		if (!color && (next === 1 || next === 2)) {
			for (const side of next === 1 ? ["Min"] : ["Min", "Max"]) {
				const name = props.name + side + "Curve";
				const value = constant(side);
				if (!(props.read(name) as Float32Array).length)
					props.write(name, new Float32Array([0, value, 1, value]));
			}
		}
		props.write(field, next);
	}
	return <PropertyRow label={props.label}>
		<div class="particle-stack">
			<For each={pair() ? ["Min", "Max"] : ["Min"]}>{side => {
				const prefix = (color ? "initial" : props.name) + side;
				const read = () => props.read(prefix + "Color") as Color;
				return <Show when={curve()} fallback={color ?
					<ColorField label={props.label} alpha read={() => [read().r, read().g, read().b, read().a]}
						write={v => props.write(prefix + "Color", new Color(...v))} /> :
					<div class="particle-input"><NumberInput label={props.label} read={() => constant(side)}
						write={v => update(side, v)} /></div>}>
					<ParticleTrack name={prefix + (color ? "Gradient" : "Curve")} label={props.label}
						read={props.read} write={props.write} />
				</Show>;
			}}</For>
		</div>
		<ModeMenu options={color ? colors : numeric} value={mode()} choose={choose} />
	</PropertyRow>;
}
