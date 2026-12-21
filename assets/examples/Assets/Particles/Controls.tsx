import { createSignal, For, Show } from "solid-js";
import { NB3DComponent, type GameScript, type ScriptContext } from "nb3d:script";
import { Action, Back, row } from "../Common";

const effects = [
	["Campfire", "篝火"], ["Smoke", "烟雾"], ["Explosion", "爆炸"], ["Fireflies", "萤火虫"],
	["Rain", "雨"], ["Snow", "雪"], ["Fountain", "喷泉"], ["Sparks", "移动火星"],
	["Stress100K", "10 万粒子"], ["StressGrid", "100 × 1000"],
] as const;

type Effect = (typeof effects)[number][0];

function emitters(node: Node, systems: ParticleSystem[] = []) {
	for (let i = 0; i < node.componentCount(); i++) {
		const component = node.component(i);
		if (component instanceof ParticleSystem) systems.push(component);
	}
	for (let i = 0; i < node.childCount(); i++) emitters(node.child(i)!, systems);
	return systems;
}

@NB3DComponent({ label: "粒子示例导航" })
export class ParticleControls implements GameScript {
	private current?: Node;
	private request = 0;
	private selection = createSignal<Effect>("Campfire");
	private paused = createSignal(false);
	private error = createSignal("");

	private stress: ParticleSystem[] = [];
	private additive = createSignal(true);
	private stats = createSignal("");
	private sampleStart = 0;
	private frames = 0;

	private resetSample() {
		this.sampleStart = 0;
		this.frames = 0;
		this.stats[1]("采样中…");
	}

	onUpdate() {
		if (!this.stress.length || this.paused[0]()) return;
		const now = Date.now();
		if (!this.sampleStart) {
			this.sampleStart = now;
			return;
		}
		this.frames++;
		const ms = now - this.sampleStart;
		if (ms < 500) return;
		const dt = ms / this.frames;
		const live = this.stress.reduce((n, system) => n + system.particleCount(), 0);
		this.stats[1](`${this.stress.length} 个系统   ·   ${live} 粒子   ·   ${(1000 / dt).toFixed(1)} FPS   ·   ${dt.toFixed(2)} ms/帧`);
		this.frames = 0;
		this.sampleStart = now;
	}

	onStart(context: ScriptContext) {
		void this.show(context, this.selection[0]());
	}

	private async show(context: ScriptContext, file: Effect) {
		const request = ++this.request;
		this.error[1]("");
		try {
			const next = await context.instantiatePrefab(`res://Assets/Particles/${file}.prefab`);
			if (request !== this.request) {
				next.removeFromParent();
				return;
			}
			this.current?.removeFromParent();
			this.current = next;
			this.stress = file === "Stress100K" || file === "StressGrid" ? emitters(next) : [];
			if (this.stress.length) {
				for (const system of this.stress) system.additive = this.additive[0]();
				this.resetSample();
			}
			this.selection[1](file);
			this.paused[1](false);
		} catch (error) {
			if (request === this.request) this.error[1](String(error));
		}
	}

	onExit() {
		this.request++;
		this.current?.removeFromParent();
		this.stress = [];
		this.current = undefined;
	}

	render(context: ScriptContext) {
		const [selected] = this.selection;
		const [paused, setPaused] = this.paused;
		const [error] = this.error;
		return <div style={{ padding: "14px", gap: "8px" }}>
			<div style={row}>
				<Back openScene={context.openScene} />
				<Action id="pause" label={paused() ? "继续" : "暂停"} click={() => {
					if (!this.current) return;
					for (const effect of emitters(this.current)) paused() ? effect.play() : effect.pause();
					if (paused() && this.stress.length) this.resetSample();
					setPaused(!paused());
				}} />
				<Action id="restart" label="重播" click={() => void this.show(context, selected())} />
			</div>
			<div style={{ ...row, gap: "4px", "flex-wrap": "wrap" }}>
				<For each={effects}>{([file, name]) =>
					<Action id={"effect-" + file} label={name} active={selected() === file}
						click={() => void this.show(context, file)} />
				}</For>
			</div>
			<Show when={selected() === "Stress100K" || selected() === "StressGrid"}>
				<div style={{ ...row, "flex-wrap": "wrap" }}>
					<For each={[true, false]}>{additive =>
						<Action id={additive ? "stress-add" : "stress-alpha"} label={additive ? "加法混合" : "透明排序"}
							active={this.additive[0]() === additive} click={() => {
								if (this.additive[0]() === additive) return;
								for (const system of this.stress) system.additive = additive;
								this.additive[1](additive);
								this.resetSample();
							}} />
					}</For>
					<span id="stress-stats" style={{ color: "#b3fff2", "background-color": "#091627df",
						"border-radius": "6px", padding: "8px", "font-size": "14px" }}>
						{paused() ? "已暂停" : this.stats[0]()}
					</span>
				</div>
			</Show>
			<Show when={error()}><span style={{ color: "#ffab93" }}>{error()}</span></Show>
		</div>;
	}
}
