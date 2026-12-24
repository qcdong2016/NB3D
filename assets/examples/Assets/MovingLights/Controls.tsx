import { createSignal, For, Show } from "solid-js";
import { NB3DComponent, type GameScript, type ScriptContext } from "nb3d:script";
import { Action, Back, row } from "../Common";
import { setTimeScale, timeScale } from "./LightMotion";

@NB3DComponent({ label: "多灯光控制" })
export class Controls implements GameScript {
	private rigs: Node[] = [];
	private elapsed = 0;

	private populate(root: Node, count: number) {
		this.clear();
		for (let ring = 0; ring < count / 16; ring++) {
			const pivot = new Node();
			pivot.setName("Forward+ " + ring);
			root.addChild(pivot);
			this.rigs.push(pivot);
			for (let j = 0; j < 16; j++) {
				const theta = (j + ring * 0.5) * Math.PI / 8;
				const radius = 2.2 + (ring % 4) * 1.35;
				const node = new Node();
				pivot.addChild(node);
				node.position = new Vector3(Math.cos(theta) * radius, 0.65 + (ring % 3) * 0.35, Math.sin(theta) * radius);
				const light = node.createComponent(PointLight)!;
				light.color = new Color(0.52 + 0.46 * Math.cos(theta), 0.42 + 0.35 * Math.cos(theta + 2.1),
					0.55 + 0.45 * Math.cos(theta + 4.2), 1);
				light.range = 2.3;
				light.intensity = 0.6 / Math.max(1, count / 64);
			}
		}
	}

	private clear() {
		for (const pivot of this.rigs) pivot.removeFromParent();
		this.rigs.length = 0;
	}

	onExit() { this.clear(); }

	onUpdate(dt: number) {
		this.elapsed += timeScale() * dt;
		this.rigs.forEach((node, i) => node.setLocal(Matrix.rotateY(this.elapsed * (i % 2 ? -1 : 1) * (0.24 + i * 0.03))));
	}

	render({ root, openScene, renderSettings: settings }: ScriptContext) {
		const [count, setCount] = createSignal(0);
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
				<For each={[0, 64, 128, 256]}>{n =>
					<Action id={"cluster-" + n} label={n ? "+" + n + " 灯" : "Forward+"} active={count() === n}
						click={() => this.populate(root, setCount(n))} />
				}</For>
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
