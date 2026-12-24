import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { clearInterval, setInterval } from "node:timers";
import { t } from "../i18n";
import type { Element } from "../runtime/nb3d-ui";
import { FloatingWindow } from "../ui/floating-window";
import { text } from "./text";

const stages = [
	["render", "#50b5ef"], ["scripts", "#a88bff"], ["physics", "#f2aa55"], ["navigation", "#38cead"],
	["audio", "#e584b4"], ["events", "#cad0db"], ["update", "#d7c87d"], ["wait", "#747f95"],
] as const;
const forwardCounters = ["localLights", "clusterReferences", "lightBytes", "instanceBytes", "depthDraws", "motionDraws", "shadowViews", "cachedShadowViews"] as const;
const counters = ["draws", "shadowDraws", "triangles", "lines", "uiDraws", "uiTriangles", "visible", "batches", "instances", "saved"] as const;
const resources = ["textures", "buffers", "transfers"] as const;
type Stage = typeof stages[number][0];
type Sample = Record<Stage | typeof forwardCounters[number] | typeof counters[number] | typeof resources[number] | "id" | "cpu" | "gpuLatency", number>;

const total = (frame: Sample) => frame.buffers + frame.textures + frame.transfers;
const mib = (bytes: number) => (bytes / 1048576).toFixed(2);
const ms = (time: number) => time < 0 ? "—" : time.toFixed(2) + " ms";

export function ProfilerWindow(props: { autoStart: boolean; close: () => void }) {
	let toolbar: Element;
	const [forward, setForward] = createSignal(false);
	const [slotCount, setSlotCount] = createSignal(100);
	const columns = createMemo(() => Array.from({ length: slotCount() }, (_, i) => i));
	const [frames, setFrames] = createSignal<Sample[]>([]);
	const [paused, setPaused] = createSignal(!props.autoStart);
	const [cursor, setCursor] = createSignal(0);
	const [base, setBase] = createSignal<Sample>();
	const index = () => paused() ? cursor() : frames().length - 1;
	const current = () => frames()[index()];
	const first = () => Math.max(0, Math.min(frames().length - slotCount(), index() - Math.floor(slotCount() / 2)));
	const visible = createMemo(() => frames().slice(first(), first() + slotCount()));
	const scale = createMemo(() => Math.ceil(Math.max(16.67, ...visible().map(f => Math.max(f.cpu, f.gpuLatency))) / 5) * 5);

	function capture() {
		// Dock splitters can change panel width without resizing the application window.
		const width = toolbar.getBoundingClientRect().width;
		if (width > 0) setSlotCount(Math.max(1, Math.min(100, Math.floor(width / 7))));
		if (paused()) return;
		const batch = Profiler.drain().map(line => JSON.parse(line) as Sample);
		if (batch.length) setFrames(previous => previous.concat(batch).slice(-600));
	}
	Profiler.setRecording(props.autoStart);
	const timer = setInterval(capture, 100);
	onCleanup(() => {
		clearInterval(timer);
		Profiler.setRecording(false);
	});

	function select(i: number) {
		if (i < 0 || i >= frames().length) return;
		Profiler.setRecording(false);
		setCursor(i);
		setPaused(true);
	}
	function resume() {
		Profiler.setRecording(true);
		setPaused(false);
	}
	function peak(key: "cpu" | "gpuLatency") {
		const samples = frames();
		select(samples.reduce((best, frame, i) => frame[key] > samples[best][key] ? i : best, 0));
	}
	function copy() {
		const keys = Object.keys(frames()[0]) as (keyof Sample)[];
		app.setClipboardText([keys.join(","), ...frames().map(frame => keys.map(key => frame[key]).join(","))].join("\n"));
	}

	return <FloatingWindow id="editor-profiler" title={t(text.title)} x={12} y={16} close={props.close}>
		<div class="row profiler-toolbar" ref={(node: Element) => { toolbar = node; }}>
			<button class="primary-action" disabled={!paused() && !current()} onClick={() => paused() ? resume() : select(index())}>
				{t(paused() ? (current() ? text.resume : text.start) : text.pause)}
			</button>
			<button disabled={index() <= 0} aria-label={t(text.previous)} onClick={() => select(index() - 1)}>‹</button>
			<button disabled={index() >= frames().length - 1} aria-label={t(text.next)} onClick={() => select(index() + 1)}>›</button>
			<button disabled={!current()} onClick={() => peak("cpu")}>CPU {t(text.peak)}</button>
			<button disabled={!current()} onClick={() => peak("gpuLatency")}>GPU {t(text.peak)}</button>
			<button disabled={!current()} onClick={() => setBase(current())}>{t(text.baseline)}</button>
			<button disabled={!current()} onClick={copy}>{t(text.copy)}</button>
			<button disabled={!current()} onClick={() => { setFrames([]); setBase(undefined); setCursor(0); }}>{t(text.clear)}</button>
		</div>
		<Show when={current()} fallback={<span>{t(paused() ? text.idle : text.waiting)}</span>}>
			{frame => <>
				<div class="row profiler-head">
					<span>{t(text.frame)} #{frame().id}</span>
					<span style={{ color: "#72caff" }}>{t(text.cpu)}  {ms(frame().cpu)}</span>
					<span style={{ color: "#71e1c0" }}>{t(text.gpuLatency)}  {ms(frame().gpuLatency)}</span>
					<span>{scale()} ms</span>
				</div>
				<div class="row profiler-chart" id="profiler-chart">
					<For each={columns()}>{i => {
						const sample = () => visible()[i];
						const height = (n: number) => Math.max(0, n / scale() * 100) + "%";
						return <button class={sample()?.id === frame().id ? "profiler-slot selected" : "profiler-slot"}
							aria-label={sample() ? t(text.frame) + " " + sample().id : ""}
							disabled={!sample()} onClick={() => select(first() + i)}>
							<div class="profiler-bar" style={{ height: height(sample()?.cpu ?? 0), "background-color": "#50b5ef" }} />
							<div class="profiler-bar" style={{ height: height(sample()?.gpuLatency ?? 0), "background-color": "#53d6b0" }} />
						</button>;
					}}</For>
				</div>
				<div class="row profiler-details">
					<div class="profiler-column" id="profiler-cpu">
						<span class="profiler-title">{t(text.cpu)} · ms</span>
						<For each={stages}>{([key, color]) => <>
							<div class="row profiler-value"><span>{t(text[key])}</span><span>{frame()[key].toFixed(3)}</span></div>
							<div class="profiler-share" style={{ width: (100 * frame()[key] / Math.max(frame().cpu, 0.001)) + "%", "background-color": color }} />
						</>}</For>
					</div>
					<div class="profiler-column" id="profiler-geometry">
						<button onClick={() => setForward(!forward())}>{forward() ? t(text.forward) : t(text.geometry)} ▸</button>
						<For each={forward() ? forwardCounters : counters}>{key => <div class="row profiler-value"><span>{t(text[key])}</span><span>{frame()[key]}</span></div>}</For>
					</div>
					<div class="profiler-column" id="profiler-memory">
						<span class="profiler-title">{t(text.memory)}</span>
						<For each={resources}>{key => <div class="row profiler-value"><span>{t(text[key])}</span><span>{mib(frame()[key])}</span></div>}</For>
						<div class="row profiler-value"><span>{t(text.total)}</span><span>{mib(total(frame()))}</span></div>
						<Show when={base()}>{baseline => <>
							<span class="profiler-title">{t(text.delta)} #{baseline().id}</span>
							<For each={resources}>{key => <div class="row profiler-value"><span>{t(text[key])}</span><span>{mib(frame()[key] - baseline()[key])}</span></div>}</For>
						</>}</Show>
					</div>
				</div>
				<span class="profiler-hint">{t(text.hint)}</span>
			</>}
		</Show>
	</FloatingWindow>;
}
