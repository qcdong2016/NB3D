import { createSignal, For, Show } from "solid-js";
import { NB3DComponent, type GameScript, type ScriptContext } from "nb3d:script";
import { Action, Back, row } from "../Common";
import { setTimeScale, timeScale } from "./LightMotion";

@NB3DComponent({ label: "多灯光控制" })
export class Controls implements GameScript {
	render({ openScene, renderSettings: settings }: ScriptContext) {
		const [exposure, setExposure] = createSignal(settings.exposure);
		const [hdr, setHdr] = createSignal(settings.hdr);
		const [mapping, setMapping] = createSignal(settings.toneMapping);
		const [bloom, setBloom] = createSignal(settings.bloom);
		const modes = [
			{ label: "直出", value: undefined },
			{ label: "Reinhard", value: ToneMapping.Reinhard },
			{ label: "ACES", value: ToneMapping.ACES },
		];
		const adjust = (step: number) => {
			settings.exposure = setExposure(Math.max(-4, Math.min(4, exposure() + step)));
		};
		const bar = { ...row, "overflow-x": "auto", gap: "5px", padding: "6px" } as const;
		return <div id="light-controls">
			<div style={{ ...bar, "justify-content": "space-between" }}>
				<Back openScene={openScene} />
				<div aria-label="灯光速度" style={{ ...row, gap: "4px" }}>
					<For each={[0, 0.5, 1, 2]}>{scale =>
						<Action id={"speed-" + scale} label={scale === 0 ? "静止" : scale + "×"}
							active={timeScale() === scale} click={() => setTimeScale(scale)} />
					}</For>
				</div>
			</div>
			<div style={bar}>
				<For each={modes}>{mode =>
					<Action id={"mapping-" + mode.label} label={mode.label}
						active={(hdr() ? mapping() : undefined) === mode.value}
						click={() => {
							settings.hdr = setHdr(mode.value !== undefined);
							if (mode.value !== undefined) settings.toneMapping = setMapping(mode.value);
						}} />
				}</For>
				<Show when={hdr()}>
					<Action id="bloom" label="Bloom" active={bloom()} click={() => settings.bloom = setBloom(!bloom())} />
					<Action id="ev-down" label="−" click={() => adjust(-0.5)} />
					<span style={{ color: "#ffffff", "font-size": "14px" }}>{exposure().toFixed(1)} EV</span>
					<Action id="ev-up" label="+" click={() => adjust(0.5)} />
				</Show>
			</div>
		</div>;
	}
}
