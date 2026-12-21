import { t } from "../../editor_app/editor/i18n";
import { text } from "./text";
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { cancelPointerDrag, startPointerDrag } from "../../editor_app/editor/ui/drag";
import type { Element, KeyEvent, PointerEvent } from "../../editor_app/editor/runtime/vibe-ui";

function formatTime(seconds: number, precise: boolean) {
	const minutes = Math.floor(seconds / 60);
	const whole = String(Math.floor(seconds % 60)).padStart(2, "0");
	const fraction = precise ? "." + (Math.floor(seconds * 10) % 10) : "";
	return `${minutes}:${whole}${fraction}`;
}

export function AudioPreviewPlayer(props: { path: string; duration: number }) {
	const source = new AudioSource();
	const [playing, setPlaying] = createSignal(false);
	const [position, setPosition] = createSignal(0);
	const [scrub, setScrub] = createSignal<number>();
	const [error, setError] = createSignal("");
	const duration = () => props.duration;
	const current = () => scrub() ?? position();
	const precise = () => duration() < 10;
	const progress = () => duration() > 0 ? Math.min(1, current() / duration()) : 0;
	let slider!: Element;
	let rail!: Element;
	onCleanup(() => {
		cancelPointerDrag(slider);
		source.stop();
	});
	createEffect(() => {
		if (!playing()) return;
		const timer = setInterval(() => {
			if (source.isPlaying()) setPosition(Math.min(source.playbackTime(), duration()));
			else {
				setPosition(duration());
				setPlaying(false);
			}
		}, 50);
		onCleanup(() => clearInterval(timer));
	});

	function togglePlayback() {
		setError("");
		if (source.isPlaying()) {
			if (source.pause()) {
				setPosition(Math.min(source.playbackTime(), duration()));
				setPlaying(false);
			} else setError(t(text.couldNotPauseAudio));
			return;
		}
		if (playing()) setPosition(duration());
		if (!source.clipPath()) {
			const clip = AudioClip.load(props.path, false);
			if (!clip) {
				setError(t(text.couldNotLoadAudio));
				return;
			}
			source.setClip(clip);
		}
		const start = position() < duration() ? position() : 0;
		const resumed = source.isPaused();
		const started = resumed ? source.resume() : source.playFrom(start);
		if (started && !resumed) setPosition(start);
		setPlaying(started);
		if (!started) setError(t(text.audioOutputFailed));
	}

	function seek(value: number) {
		const next = Math.max(0, Math.min(value, duration()));
		if ((source.isPlaying() || source.isPaused()) && !source.seek(next)) {
			setError(t(text.couldNotSeekToThatPosition));
			return;
		}
		if (playing() && !source.isPlaying()) setPlaying(false);
		setError("");
		setPosition(next);
	}

	function sample(event: PointerEvent) {
		const bounds = rail.getBoundingClientRect();
		if (bounds.width <= 0) return;
		const fraction = Math.max(0, Math.min((event.clientX - bounds.left) / bounds.width, 1));
		setScrub(fraction * duration());
	}

	function seekWithKeyboard(event: KeyEvent) {
		const step = Math.min(5, duration() / 10);
		let next: number;
		switch (event.key) {
			case "ArrowLeft": next = current() - step; break;
			case "ArrowRight": next = current() + step; break;
			case "Home": next = 0; break;
			case "End": next = duration(); break;
			default: return;
		}
		event.preventDefault();
		seek(next);
	}

	return <>
		<div class="row asset-audio-player">
			<button class="asset-audio-toggle" aria-label={playing() ? t(text.pauseAudio) : t(text.playAudio)}
				onClick={togglePlayback}>{playing() ? "\uF04C" : "\uF04B"}</button>
			<div class="asset-audio-timeline">
				<span class="asset-audio-time">{formatTime(current(), precise())} / {formatTime(duration(), precise())}</span>
				<button class="asset-audio-slider" role="slider" aria-label={t(text.audioPlaybackPosition)}
					aria-valuemin={0} aria-valuemax={duration()} aria-valuenow={current()}
					aria-valuetext={formatTime(current(), precise())}
					disabled={duration() <= 0} ref={(element: Element) => { slider = element; }}
					onKeyDown={seekWithKeyboard}
					onPointerDown={(event: PointerEvent) => {
						startPointerDrag(event, slider, {
							threshold: 0,
							start: pointer => { slider.focus(); sample(pointer); },
							move: sample,
							finish: committed => {
								const next = scrub();
								setScrub(undefined);
								if (committed && next !== undefined) seek(next);
							},
						});
					}}>
					<div class="asset-audio-rail" ref={(element: Element) => { rail = element; }}>
						<div class="asset-audio-fill" style={{ width: progress() * 100 + "%" }} />
						<div class="asset-audio-thumb-track">
							<div style={{ "flex-grow": progress() }} />
							<div class="asset-audio-thumb" />
							<div style={{ "flex-grow": 1 - progress() }} />
						</div>
					</div>
				</button>
			</div>
		</div>
		<Show when={error()}><span class="editor-error" role="alert">{error()}</span></Show>
	</>;
}
