import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { t } from "../../../editor_app/editor/i18n";
import type { Element, PointerEvent } from "../../../editor_app/editor/runtime/vibe-ui";
import { Dropdown } from "../../../editor_app/editor/ui/dropdown";
import { Popover } from "../../../editor_app/editor/ui/popover";
import { ParticlePicker } from "./particle-picker";
import { Checker, type RGBA } from "../../../editor_app/editor/ui/color-field";
import { cancelPointerDrag, startPointerDrag } from "../../../editor_app/editor/ui/drag";
import { curvePoints, handles, Interpolation, resizeSegments, segment, type Segment } from "./particle-curve";
import { Checkbox, NumberInput } from "../../../editor_app/editor/ui/property-fields";

type Key = number[];
type Rail = "color" | "opacity" | "curve";
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const percent = (v: number) => (100 * v) + "%";
const hex = (values: number[]) => "#" + values.map(v => Math.round(clamp(v) * 255).toString(16).padStart(2, "0")).join("");
const [custom, setCustom] = createSignal<{ keys: Key[]; segments: Segment[] }[]>([]);
const row = { "flex-direction": "row", gap: "4px", "align-items": "center" } as const;

function unpack(flat: Float32Array, stride: number): Key[] {
	return Array.from({ length: Math.floor(flat.length / stride) }, (_, i) =>
		Array.from({ length: stride }, (_, j) => flat[i * stride + j]));
}

function sample(keys: Key[], time: number, fixed = false): number[] {
	const i = keys.findIndex(key => key[0] >= time);
	if (i < 1) return keys[i === 0 ? 0 : keys.length - 1].slice(1);
	const a = keys[i - 1], b = keys[i];
	const f = fixed && time !== b[0] ? 0 : (time - a[0]) / (b[0] - a[0]);
	return b.slice(1).map((v, j) => a[j + 1] + (v - a[j + 1]) * f);
}

function times(keys: Key[]) {
	return [...new Set([0, ...keys.map(k => k[0]), 1])].sort((a, b) => a - b);
}

export function ParticleTrack(props: {
	name: string;
	label: string;
	read: (name: string) => unknown;
	write: (name: string, value: unknown) => boolean;
}) {
	const gradient = props.name.toLowerCase().endsWith("gradient");
	const initial = gradient && props.name !== "gradient";
	const prefix = initial ? props.name.slice(0, -8) : "";
	const opacityName = initial ? prefix + "Opacity" : "opacityStops";
	const fixedName = initial ? prefix + "Fixed" : "gradientFixed";
	const fixed = () => gradient && Boolean(props.read(fixedName));
	const [open, show] = createSignal(false);
	let anchor!: Element;
	const [rail, setRail] = createSignal<Rail>(gradient ? "color" : "curve");
	const [index, select] = createSignal(0);
	const fallback = () => {
		const base = props.name.replace(/(Min|Max)Curve$/, "");
		return base === props.name ? 1 : Number(props.read(base));
	};
	const raw = createMemo(() => {
		const keys = unpack(props.read(props.name) as Float32Array, gradient ? 5 : 2);
		return keys.length || gradient ? keys : [[0, fallback()], [1, fallback()]];
	});
	const tangentField = props.name + "Tangents";
	const segments = createMemo(() => {
		if (gradient) return [];
		const values = unpack(props.read(tangentField) as Float32Array, 5) as Segment[];
		return raw().slice(1).map((_, i) => values[i] ?? segment(raw(), i, Interpolation.Linear));
	});
	const [all, setAll] = createSignal(true);
	const colors = createMemo(() => {
		if (raw().length) return raw();
		return (initial ? [prefix + "Color", prefix + "Color"] : ["startColor", "endColor"]).map((name, i) => {
			const c = props.read(name) as Color;
			return [i, c.r, c.g, c.b, c.a];
		});
	});
	const opacity = createMemo(() => {
		if (!gradient) return [];
		const stops = unpack(props.read(opacityName) as Float32Array, 2);
		return stops.length ? stops : colors().map(key => [key[0], key[4]]);
	});
	const keys = (type: Rail) => type === "opacity" ? opacity() : type === "color" ? colors() : raw();
	const current = () => keys(rail());
	const selected = () => Math.min(index(), current().length - 1);
	const key = () => current()[selected()];
	const segmentIndex = () => Math.min(selected(), segments().length - 1);
	const points = createMemo(() => gradient ? [] : curvePoints(raw(), segments()));
	const controls = createMemo(() => segments().flatMap((s, i) => {
		if (s[0] !== Interpolation.Smooth || (i !== selected() && i + 1 !== selected())) return [];
		const side = selected() - i;
		return [{ i, side, point: handles(raw(), i, s)[side] }];
	}));
	// Keep the vertical scale stable while the user moves an extreme point.
	const [dragBounds, setDragBounds] = createSignal<number[]>();
	const bounds = createMemo(() => {
		const fixed = dragBounds();
		if (fixed) return fixed;
		const values = raw().map(k => k[1]);
		for (const [i, s] of segments().entries()) {
			if (s[0] === Interpolation.Smooth) values.push(...handles(raw(), i, s).map(k => k[1]));
		}
		const lo = Math.min(0, ...values), hi = Math.max(1, ...values);
		const margin = (hi - lo) * 0.1;
		return [lo - margin, hi + margin];
	});
	const height = (v: number) => (v - bounds()[0]) / (bounds()[1] - bounds()[0]);
	const graph = (path: Key[]) => path.map(([x, y]) => clamp(x) + " " + clamp(height(y))).join(" ");
	// Keep the native array identity. A drag reuses unchanged rows from the memo.
	function writeKeys(name: string, next: Key[], previous?: Key[]) {
		let array = props.read(name) as Float32Array;
		const stride = next[0]?.length ?? 0;
		const length = next.length * stride;
		if (array.length !== length) {
			array = new Float32Array(length);
			previous = undefined;
		}
		for (let i = 0; i < next.length; i++) {
			const key = next[i];
			if (previous?.[i] === key) continue;
			array.set(key, i * stride);
		}
		return props.write(name, array);
	}
	function saveSegments(next: Segment[]) {
		if (next.some(s => s[0] !== Interpolation.Linear) && !(props.read(props.name) as Float32Array).length)
			writeKeys(props.name, raw());
		return writeKeys(tangentField, next.every(s => s[0] === Interpolation.Linear) ? [] : next, segments());
	}
	function setMode(mode: Interpolation) {
		saveSegments(segments().map((s, i) => all() || i === segmentIndex() ? segment(raw(), i, mode) : s));
	}
	const modes = [
		{ mode: Interpolation.Smooth, cn: "平滑", en: "Smooth" },
		{ mode: Interpolation.Linear, cn: "线性", en: "Linear" },
		{ mode: Interpolation.Step, cn: "阶梯", en: "Step" },
	];
	const isMode = (mode: Interpolation) => all() ? segments().every(s => s[0] === mode)
		: segments()[segmentIndex()]?.[0] === mode;
	const stops = createMemo(() => {
		if (!gradient) return [];
		return times([...colors(), ...opacity()]).map(time => ({
			time, tint: hex([...sample(colors(), time, fixed()).slice(0, 3), sample(opacity(), time, fixed())[0]]),
		}));
	});
	function save(type: Rail, next: Key[]) {
		// Freeze the original alpha positions before the first independent RGB edit.
		if (type === "color" && !(props.read(opacityName) as Float32Array).length &&
			!writeKeys(opacityName, opacity())) return false;
		const resized = type === "curve" && next.length !== raw().length
			? resizeSegments(raw(), next, segments()) : undefined;
		if (!writeKeys(type === "opacity" ? opacityName : props.name, next, keys(type))) return false;
		return !resized || saveSegments(resized);
	}
	function replace(type: Rail, i: number, value: Key) {
		const list = keys(type);
		value[0] = Math.fround(value[0]);
		if (value[0] <= (list[i - 1]?.[0] ?? -1) || value[0] >= (list[i + 1]?.[0] ?? 2)) return false;
		return save(type, list.map((old, j) => i === j ? value : old));
	}
	function insert(type: Rail, time: number, value?: number) {
		const list = keys(type);
		time = Math.fround(time);
		if (list.length >= 64 || list.some(k => k[0] === time)) return;
		const next = [time, ...(value === undefined ? sample(type === "curve" ? points() : list, time, fixed()) : [value])];
		const sorted = [...list, next].sort((a, b) => a[0] - b[0]);
		if (save(type, sorted)) {
			setRail(type);
			select(sorted.indexOf(next));
		}
	}
	function add() {
		const points = times(current());
		let widest = 0, time = 0;
		for (let i = 1; i < points.length; ++i) {
			const gap = points[i] - points[i - 1];
			if (gap > widest) { widest = gap; time = points[i] - gap / 2; }
		}
		insert(rail(), time);
	}
	let surface: Element | undefined;
	onCleanup(() => { if (surface) cancelPointerDrag(surface); });
	let pendingStop: { type: Rail; time: number } | undefined;
	function doubleClick() {
		if (pendingStop) insert(pendingStop.type, pendingStop.time);
		pendingStop = undefined;
	}
	function down(event: PointerEvent) {
		pendingStop = undefined;
		if (!surface || event.button !== 0) return;
		const box = surface.getBoundingClientRect();
		if (!box.width || !box.height) return;
		const x = event.clientX - box.left, y = event.clientY - box.top;
		const type: Rail = !gradient ? "curve" : y < 20 ? "opacity" : "color";
		const list = keys(type);
		const [min, max] = bounds();
		const valueAt = (py: number) => min + (max - min) * clamp(1 - py / box.height);
		if (!gradient) {
			for (const { i, side, point } of controls()) {
				const dx = x - point[0] * box.width, dy = y - (1 - height(point[1])) * box.height;
				const distance = Math.hypot(dx, dy);
				if (distance > 8 || raw().some(k => Math.hypot(x - k[0] * box.width,
					y - (1 - height(k[1])) * box.height) < distance)) continue;
				const a = raw()[i], b = raw()[i + 1];
				const initial = segments()[i];
				const slot = side ? 3 : 1;
				startPointerDrag(event, surface, {
					threshold: 1,
					start: () => setDragBounds([min, max]),
					move(pointer) {
						const dt = (pointer.clientX - event.clientX) / box.width / (b[0] - a[0]);
						const time = initial[slot] + dt;
						const next: Segment = [...initial];
						next[slot] = side ? Math.max(initial[1], Math.min(0.97, time))
							: Math.min(initial[3], Math.max(0.03, time));
						const v = valueAt(pointer.clientY - box.top - dy);
						next[slot + 1] = v - (side ? b : a)[1];
						saveSegments(segments().map((s, j) => j === i ? next : s));
					},
					finish: () => setDragBounds(undefined),
				});
				return;
			}
		}
		let i = -1, distance = type === "opacity" ? 7 : 10;
		for (let j = 0; j < list.length; ++j) {
			const dx = x - list[j][0] * box.width;
			const dy = gradient ? 0 : y - (1 - height(list[j][1])) * box.height;
			const d = Math.hypot(dx, dy);
			if (d <= distance) { i = j; distance = d; }
		}
		if (i === -1) {
			if (gradient) pendingStop = { type, time: clamp(x / box.width) };
			else insert(type, clamp(x / box.width), valueAt(y));
			return;
		}
		setRail(type);
		select(i);
		const original = list[i];
		startPointerDrag(event, surface, { threshold: 1,
			start: () => { if (!gradient) setDragBounds([min, max]); },
			finish: () => setDragBounds(undefined),
			move(pointer) {
				const time = clamp(original[0] + (pointer.clientX - event.clientX) / box.width);
				const value = original[1] + (event.clientY - pointer.clientY) * (max - min) / box.height;
				if (gradient) {
					const others = list.filter(point => point !== original);
					if (others.some(point => point[0] === time)) return;
					const moved = [time, ...original.slice(1)];
					const sorted = [...others, moved].sort((a, b) => a[0] - b[0]);
					if (save(type, sorted)) select(sorted.indexOf(moved));
				} else replace(type, i, [time, Math.max(min, Math.min(max, value))]);
			},
		});
	}
	const active = (type: Rail, i: number) => type === rail() && i === selected();
	const grid = Array.from({ length: 11 }, (_, i) => i / 10);
	const line = () => "#ee3939 #00000000 " + graph(points());
	const presets = [
		[[0, 1], [1, 1]], [[0, 0], [1, 1]], [[0, 1], [1, 0]],
		[[0, 0], [0.5, 1], [1, 0]], [[0, 1], [0.5, 0], [1, 1]], [[0, 0], [0.2, 1], [1, 0]],
	];
	const [library, setLibrary] = createSignal(false);
	const choices = createMemo(() => library() ? custom() : presets.map((keys, index) => ({
		keys, segments: keys.slice(1).map((_, i) => segment(keys, i, index > 2 ? Interpolation.Smooth : Interpolation.Linear)),
	})));
	function presetLine(keys: Key[], parts: Segment[]) {
		const path = curvePoints(keys, parts);
		const values = path.map(k => k[1]);
		const lo = Math.min(0, ...values), hi = Math.max(1, ...values);
		return "#e83939 #00000000 " + path.map(([x, y]) => x + " " + (0.06 + 0.88 * (y - lo) / (hi - lo))).join(" ");
	}
	function Ramp() {
		return <>
			<Checker />
			<For each={stops().slice(1)}>{(stop, i) => <div class="color-gradient" style={{
				left: percent(stops()[i()].time), width: percent(stop.time - stops()[i()].time),
				"background-gradient": "horizontal " + stops()[i()].tint + " " + (fixed() ? stops()[i()].tint : stop.tint),
			}} />}</For>
		</>;
	}
	function readColor(): RGBA {
		const time = key()[0];
		const rgb = sample(colors(), time, fixed());
		return [rgb[0], rgb[1], rgb[2], sample(opacity(), time, fixed())[0]];
	}
	function writeColor(value: RGBA) {
		const time = key()[0];
		if (rail() === "color" && value[3] === readColor()[3]) {
			replace("color", selected(), [time, ...value.slice(0, 3), key()[4]]);
			return;
		}
		const i = opacity().findIndex(k => k[0] === time);
		if (i >= 0) replace("opacity", i, [time, value[3]]);
		else if (opacity().length < 64) save("opacity", [...opacity(), [time, value[3]]].sort((a, b) => a[0] - b[0]));
	}
	function Plot() {
		return (
			<div class="particle-plot">
				<Show when={!gradient}><div style={{ width: "34px" }} /></Show>
				<div class="particle-surface" onPointerDown={down} onDblClick={doubleClick} aria-label={props.label} ref={(node: Element) => { surface = node; }}
					style={{ height: gradient ? "66px" : "240px" }}>
					<Show when={gradient} fallback={<>
						<For each={grid}>{n => <>
							<div class="particle-grid-v" style={{ left: percent(n) }} />
							<div class="particle-grid-h" style={{ top: percent(n) }} />
							<span class="particle-x" style={{ left: percent(n) }}>{n}</span>
						</>}</For>
						<For each={[0, 0.5, 1]}>{n =>
							<span class="particle-y" style={{ top: percent(1 - n) }}>{Number((bounds()[0] + n * (bounds()[1] - bounds()[0])).toPrecision(3))}</span>
						}</For>
						<div class="color-gradient" style={{ "background-graph": line() }} />
						<div class="particle-guide" style={{ left: percent(key()[0]), top: percent(1 - height(key()[1])), height: percent(height(key()[1])) }} />
						<For each={controls()}>{control => <>
							<div class="color-gradient" style={{ "background-graph": "#d8d8d8 #00000000 " +
								graph(control.side ? [control.point, raw()[control.i + 1]] : [raw()[control.i], control.point]) }} />
							<div class="particle-tangent" style={{ left: percent(control.point[0]), top: percent(1 - height(control.point[1])) }} />
						</>}</For>
						<For each={raw()}>{(point, i) => <div class="particle-point" style={{
							left: percent(point[0]), top: percent(1 - height(point[1])),
							"background-color": active("curve", i()) ? "#ffdc48" : "#f44343",
						}} />}</For>
					</>}>
						<div class="particle-ramp"><Ramp /></div>
						<For each={["opacity", "color"] as const}>{type =>
							<For each={keys(type)}>{(point, i) => <div class={type === "opacity" ? "particle-stop particle-opacity-stop" : "particle-stop"} style={{
								left: percent(point[0]), top: type === "opacity" ? "11px" : "57px",
								"border-color": active(type, i()) ? "#ffce72" : "#abb4bf",
								"background-color": hex(type === "opacity" ? Array(3).fill(point[1]) : point.slice(1, 4)),
							}}>
								<div class="particle-pin" style={{ top: type === "opacity" ? "8px" : "-7px",
									"background-color": active(type, i()) ? "#ffce72" : "#abb4bf" }} />
							</div>}</For>
						}</For>
					</Show>
				</div>
			</div>
		);
	}
	function location() {
		return <>
			<span>{t({ cn: "位置 %", en: "Location %" })}</span>
			<NumberInput label="Position %" range={[0, 100]} step={1} read={() => key()[0] * 100}
				write={time => replace(rail(), selected(), [time / 100, ...key().slice(1)])} />
		</>;
	}
	function remove() {
		save(rail(), current().filter((_, j) => j !== selected()));
		select(Math.max(0, index() - 1));
	}
	function reset() {
		if (gradient) {
			writeKeys(opacityName, []);
			props.write(fixedName, false);
		} else saveSegments([]);
		writeKeys(props.name, []);
		select(0);
	}
	return <>
		<button class="particle-preview" aria-label={props.label} aria-expanded={open()}
			ref={(node: Element) => { anchor = node; }} onClick={() => show(true)}>
			<Show when={gradient} fallback={<div class="color-gradient" style={{ "background-graph": line() }} />}>
				<Ramp />
			</Show>
		</button>
		<Show when={open()}>
			<Popover anchor={anchor} preferSide role="dialog" label={props.label}
				class={gradient ? "particle-dialog particle-gradient-dialog" : "particle-dialog particle-curve-dialog"}
				dismiss={() => { if (surface) cancelPointerDrag(surface); show(false); }}>
				{close => <>
					<div style={row}>
						<span class="particle-title">{props.label}</span>
						<Show when={!gradient}>
							<For each={modes}>{item =>
								<button class={isMode(item.mode) ? "particle-mode particle-mode-selected" : "particle-mode"}
									aria-pressed={isMode(item.mode)} onClick={() => setMode(item.mode)}>{t(item)}</button>
							}</For>
							<Checkbox label={t({ cn: "全部曲线段", en: "All segments" })} checked={all()} onChange={setAll} />
							<span>{all() ? t({ cn: "全部", en: "All" }) : (segmentIndex() + 1) + " → " + (segmentIndex() + 2)}</span>
						</Show>
						<button onClick={reset}>{t({ cn: "重置", en: "Reset" })}</button>
						<button onClick={close}>×</button>
					</div>
					<Show when={gradient} fallback={
						<div class="particle-curve-content">
							<div class="particle-library">
								<div style={row}>
									<button class={library() ? "" : "particle-mode-selected"} onClick={() => setLibrary(false)}>{t({ cn: "预设", en: "Presets" })}</button>
									<button class={library() ? "particle-mode-selected" : ""} onClick={() => setLibrary(true)}>{t({ cn: "自定义", en: "Custom" })}</button>
								</div>
								<button onClick={() => { setCustom([...custom(), { keys: raw(), segments: segments() }]); setLibrary(true); }}>
									{t({ cn: "＋ 保存曲线", en: "+ Save curve" })}
								</button>
								<div class="particle-presets">
									<For each={choices()}>{item =>
										<button class="particle-preset" onClick={() => {
											writeKeys(props.name, item.keys);
											saveSegments(item.segments);
											select(0);
										}}>
											<div class="color-gradient" style={{ "background-graph": presetLine(item.keys, item.segments) }} />
										</button>
									}</For>
								</div>
							</div>
							<div class="particle-chart">
								<Plot />
								<div style={row}>
									{location()}
									<span>{t({ cn: "值", en: "Value" })}</span>
									<NumberInput label={props.label} read={() => key()[1]}
										write={v => replace("curve", selected(), [key()[0], v])} />
									<button onClick={add} disabled={current().length >= 64}>+</button>
									<button onClick={remove} disabled={current().length <= 1}>−</button>
								</div>
							</div>
						</div>
					}>
						<Plot />
						<div style={row}>
							<span>{t({ cn: "模式", en: "Mode" })}</span>
							<div style={{ width: "122px" }}>
								<Dropdown label={props.label} value={fixed() ? "fixed" : "blend"} options={[
									{ value: "blend", label: t({ cn: "混合", en: "Blend" }) },
									{ value: "fixed", label: t({ cn: "固定", en: "Fixed" }) },
								]} onChange={v => props.write(fixedName, v === "fixed")} />
							</div>
							{location()}
							<button onClick={remove} disabled={current().length <= 1}>{t({ cn: "删除", en: "Delete" })}</button>
						</div>
						<ParticlePicker read={readColor} write={writeColor} opacity={rail() === "opacity"} />
						<span class="editor-hint">{t({ cn: "上方调不透明度，下方调颜色。双击空白处添加，拖动色标调整位置。", en: "Opacity above, color below. Double-click to add a stop or drag to move it." })}</span>
					</Show>
				</>}
			</Popover>
		</Show>
	</>;
}
