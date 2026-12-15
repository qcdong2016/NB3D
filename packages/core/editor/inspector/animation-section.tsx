import { clearInterval, setInterval } from "node:timers";
import { createEffect, createSignal, on, onCleanup, Show } from "solid-js";
import { subassetReference } from "../assets/reference";
import { modelSubassetName, type IndexedModelSubasset } from "../assets/model-info";
import { t } from "../i18n";
import { registerInspectorSection, type InspectorSectionProps } from "./sections";
import { projects } from "../project/store";
import { AssetDropField } from "../ui/asset-drop-field";
import { Dropdown } from "../ui/dropdown";
import { NumberInput, PropertyRow } from "../ui/property-fields";

function AnimationSection(props: InspectorSectionProps) {
	const player = props.component as AnimationPlayer;
	const selected = () => {
		props.resourceRevision;
		return props.resources.animationClip(props.node, props.index);
	};
	const model = () => {
		const reference = selected();
		return reference && projects.modelSubasset(reference)?.kind === "clip" ? projects.assetEntry(reference) : undefined;
	};
	const clips = () => model()?.subassets?.filter(item => item.kind === "clip") ?? [];

	const duration = () => { props.resourceRevision; return player.duration(); };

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

	function changeClip(clip: IndexedModelSubasset) {
		stop();
		props.resources.setAnimationClip(props.node, props.index, subassetReference(clip));
		props.onResourceEdit();
	}

	return <Show when={model()}>
		<PropertyRow label={t("modelAnimationClip")}>
			<AssetDropField typeLabel={t("modelAnimationClip")} reference={selected()}
				accepts={entry => entry.subasset?.kind === "clip" && entry.guid === model()?.guid}
				onDrop={entry => { if (entry.subasset?.kind === "clip") changeClip(entry.subasset); }} />
		</PropertyRow>
		<Show when={clips().length > 1}>
			<PropertyRow label={t("switchAnimationClip")}>
				<Dropdown label={t("switchAnimationClip")} value={selected() ?? ""}
					options={clips().map(clip => ({ value: subassetReference(clip), label: modelSubassetName(clip) }))}
					onChange={value => {
						const clip = clips().find(item => subassetReference(item) === value);
						if (clip) changeClip(clip);
					}} />
			</PropertyRow>
		</Show>
		<PropertyRow label={t("animationPreviewTime")}>
			<NumberInput label={t("animationPreviewTime")} read={() => Number(seconds().toFixed(3))}
				write={value => { pause(); return seek(value); }} />
		</PropertyRow>
		<div class="row">
			<button disabled={!duration()} onClick={() => playing() ? pause() : play()}>
				{playing() ? t("pauseAnimation") : t("playAnimation")}
			</button>
			<button onClick={stop}>{t("stop")}</button>
		</div>
	</Show>;
}

registerInspectorSection("AnimationPlayer", AnimationSection);
