import { clearInterval, setInterval } from "node:timers";
import { createEffect, createSignal, on, onCleanup, Show } from "solid-js";
import { t } from "../i18n";
import { registerInspectorSection, type InspectorSectionProps } from "./sections";
import { projects } from "../project/store";
import { Dropdown } from "../ui/dropdown";
import { NumberInput, PropertyRow } from "../ui/property-fields";

function AnimationSection(props: InspectorSectionProps) {
	const player = props.component as AnimationPlayer;
	const selected = () => {
		props.resourceRevision;
		return props.resources.animationClip(props.node, props.index);
	};
	const info = () => {
		const saved = selected();
		const imported = saved && projects.assetEntry(saved.reference)?.imported;
		return imported?.kind === "model" && saved?.clip !== undefined ? imported : undefined;
	};

	const [seconds, setSeconds] = createSignal(0);
	const [playing, setPlaying] = createSignal(false);
	let timer: ReturnType<typeof setInterval> | undefined;
	function pause() {
		if (timer !== undefined) clearInterval(timer);
		timer = undefined;
		setPlaying(false);
	}
	function stop() {
		pause();
		player.stopPose();
		player.restart();
		setSeconds(0);
	}
	function seek(value: number) {
		if (!Number.isFinite(value) || value < 0 || value > player.duration()) return false;
		player.seek(value);
		setSeconds(value);
		return true;
	}
	function play() {
		const duration = player.duration();
		if (!duration || timer !== undefined) return;
		const started = performance.now() - seconds() * 1000;
		setPlaying(true);
		timer = setInterval(() => {
			if (!seek(((performance.now() - started) / 1000) % duration)) stop();
		}, 16);
	}
	createEffect(on(() => { props.resourceRevision; return player.clipPath(); }, stop));
	onCleanup(stop);

	return <Show when={info()}>{model => <>
		<PropertyRow label={t("modelAnimationClip")}>
			<Dropdown label={t("modelAnimationClip")} value={String(selected()?.clip ?? 0)}
				options={model().clips.map((clip, index) => ({
					value: String(index), label: clip.name || t("unnamedAnimationClip", { index: index + 1 }),
				}))} onChange={value => {
					const saved = selected();
					if (!saved) return;
					stop();
					props.resources.setAnimationClip(props.node, props.index, saved.reference, Number(value));
					props.onResourceEdit();
				}} />
		</PropertyRow>
		<PropertyRow label={t("animationPreviewTime")}>
			<NumberInput label={t("animationPreviewTime")} read={() => Number(seconds().toFixed(3))}
				write={value => { pause(); return seek(value); }} />
		</PropertyRow>
		<div class="row">
			<button disabled={!model().clips[selected()?.clip ?? 0]?.duration} onClick={() => playing() ? pause() : play()}>
				{playing() ? t("pauseAnimation") : t("playAnimation")}
			</button>
			<button onClick={stop}>{t("stop")}</button>
		</div>
	</>}</Show>;
}

registerInspectorSection("AnimationPlayer", AnimationSection);
