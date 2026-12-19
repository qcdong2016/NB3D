import { clearInterval, setInterval } from "node:timers";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { t } from "../i18n";
import { registerSceneComponent } from "../scene/component-extensions";
import type { Element, PointerEvent } from "../runtime/vibe-ui";
import { cancelPointerDrag, startPointerDrag } from "../ui/drag";
import { Checkbox, NumberInput, PropertyRow } from "../ui/property-fields";
import { BirthParameter, variations } from "./particle-parameters";
import { ParticleTrack } from "./particle-track";
import { ReflectedProperties } from "./property-editors";
import { reflectedFields, propertyLabel } from "./reflected-fields";
import { registerInspectorSection, type InspectorSectionProps } from "./sections";

const groups = [
	["", "基础", "Main", "playOnAwake looping prewarm duration startDelay simulationSpeed maxParticles randomSeed worldSpace lifetime initialColor startSize startSpeed startRotation gravity gravityCurve"],
	["emission", "发射", "Emission", "emissionRate rateOverDistance burstCount burstTime burstCycles burstInterval burstProbability"],
	["shape", "发射形状", "Shape", "shape offset radius angle thickness boxSize"],
	["velocity", "生命周期速度", "Velocity over lifetime", "velocity speedCurve"],
	["force", "生命周期加速度", "Force over lifetime", "force forceCurve"],
	["size", "生命周期大小", "Size over lifetime", "sizeCurve"],
	["rotation", "生命周期旋转", "Rotation over lifetime", "spin spinCurve"],
	["color", "生命周期颜色", "Color over lifetime", "gradient alphaCurve randomTint"],
	["sheet", "序列帧动画", "Texture animation", "columns rows frameRate frameCycles randomFrame randomRow frameRow interpolateFrames"],
	["limit", "速度限制", "Limit velocity", "drag speedLimit"],
	["renderer", "渲染", "Renderer", "material texture additive softness facing stretch"],
] as const;
const tracks: Record<string, string> = {
	gradient: "颜色渐变", alphaCurve: "透明度", sizeCurve: "大小", speedCurve: "速度",
	spinCurve: "旋转", gravityCurve: "重力", forceCurve: "加速度",
};
const trackLabel = (name: string) => t({ cn: tracks[name], en: name });

const row = { "flex-direction": "row", gap: "4px", "align-items": "center" } as const;
const clamp = (v: number) => Math.max(0, Math.min(1, v));

// New emitters start with only the modules used by the default effect.
registerSceneComponent("ParticleSystem", {
	added(_node, component) {
		const system = component as ParticleSystem;
		system.velocityEnabled = system.forceEnabled = system.limitEnabled = false;
		system.sizeEnabled = system.rotationEnabled = system.sheetEnabled = false;
	},
});

registerInspectorSection("ParticleSystem", ParticleInspector,
	reflectedFields("ParticleSystem", () => true).map(field => field.name));

function ParticleInspector(props: InspectorSectionProps) {
	const system = props.component as ParticleSystem;
	const fields = reflectedFields(props.type, () => true);
	const [status, setStatus] = createSignal("");
	const timer = setInterval(() => setStatus(system.elapsed().toFixed(2) + " s  ·  " + system.particleCount() + " / " + system.maxParticles), 100);
	onCleanup(() => clearInterval(timer));
	const visible = (name: string) => {
		const shape = props.read("shape");
		if (name === "boxSize") return shape === ParticleShape.Box;
		if (name === "angle") return shape === ParticleShape.Cone;
		if (name === "thickness" || name === "radius") return shape !== ParticleShape.Point && shape !== ParticleShape.Box;
		if (name === "stretch") return props.read("facing") === ParticleFacing.Stretched;
		if (name === "frameRow") return !props.read("randomRow");
		if (name === "frameCycles") return Number(props.read("frameRate")) === 0;
		return true;
	};
	const seek = (time: number) => {
		system.restart();
		system.pause();
		system.simulate(time);
		return true;
	};
	let timeline!: Element;
	onCleanup(() => cancelPointerDrag(timeline));
	const duration = () => Math.min(60, Math.max(0.1, Number(props.read("duration")) + Number(props.read("startDelay"))));
	const scrub = (event: PointerEvent) => {
		const box = timeline.getBoundingClientRect();
		const move = (pointer: PointerEvent) => seek(clamp((pointer.clientX - box.left) / box.width) * duration());
		startPointerDrag(event, timeline, { threshold: 0, start: move, move });
	};
	const write = (name: string, value: unknown) => {
		if (!props.write(name, value)) return false;
		if (["worldSpace", "randomSeed", "prewarm", "startDelay"].includes(name)) system.restart();
		return true;
	};
	return <>
		<div style={row}>
			<button onClick={() => system.play()}>{t({ cn: "播放", en: "Play" })}</button>
			<button onClick={() => system.pause()}>{t({ cn: "暂停", en: "Pause" })}</button>
			<button onClick={() => system.stop()}>{t({ cn: "停止", en: "Stop" })}</button>
			<button onClick={() => system.restart()}>{t({ cn: "重播", en: "Restart" })}</button>
			<button onClick={() => { system.pause(); system.simulate(1 / 60); }}>+1</button>
		</div>
		<span>{status()}</span>
		<div ref={(element: Element) => { timeline = element; }} onPointerDown={scrub}
			style={{ "pointer-events": "auto", height: "12px", "background-color": "#182434", "justify-content": "center" }}>
			<div style={{ height: "6px", "background-color": "#47aec7", width: (() => {
				status();
				const time = system.elapsed() / duration();
				return (system.looping ? time % 1 : clamp(time)) * 100 + "%";
			})() }} />
		</div>
		<PropertyRow label={t({ cn: "定位（秒）", en: "Seek (s)" })}>
			<NumberInput label="Time" range={[0, 60]} read={() => { status(); return Number(system.elapsed().toFixed(2)); }}
				write={seek} />
		</PropertyRow>
		<div class="particle-modules">
			<For each={groups}>{([id, cn, en, list]) => {
				const [open, expand] = createSignal(!id);
				const enabled = () => !id || Boolean(props.read(id + "Enabled"));
				const title = () => t({ cn, en });
				return <>
					<div class="particle-module">
						<button class="particle-fold" aria-expanded={open()} onClick={() => expand(!open())}>
							{open() ? "\uF107" : "\uF105"}
						</button>
						<Show when={id}>
							<Checkbox label={title()} checked={enabled()} onChange={on => write(id + "Enabled", on)} />
						</Show>
						<button class="particle-module-name" aria-expanded={open()} onClick={() => expand(!open())}>{title()}</button>
					</div>
					<Show when={open()}>
						<div class="particle-fields">
							<For each={list.split(" ")}>{name => {
								const field = fields.find(f => f.name === name);
								if (tracks[name]) return <PropertyRow label={trackLabel(name)}>
									<ParticleTrack name={name} label={trackLabel(name)} read={props.read} write={write} />
								</PropertyRow>;
								if (variations[name] || name === "initialColor")
									return <BirthParameter name={name} read={props.read} write={write}
										label={field ? propertyLabel(props.type, field) : t({ cn: "初始颜色", en: "Start color" })} />;
								return field && <ReflectedProperties type={props.type} fields={[field]} has={visible} read={props.read} write={write} />;
							}}</For>
						</div>
					</Show>
				</>;
			}}</For>
		</div>
	</>;
}
