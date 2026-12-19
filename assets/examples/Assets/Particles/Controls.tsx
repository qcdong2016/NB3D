import { createSignal, For, Show } from "solid-js";
import { VibeComponent, type GameScript, type ScriptContext } from "vibe:script";
import { Action, Back, row } from "../Common";

const effects = [
	["Campfire", "篝火"], ["Smoke", "烟雾"], ["Explosion", "爆炸"], ["Fireflies", "萤火虫"],
	["Rain", "雨"], ["Snow", "雪"], ["Fountain", "喷泉"], ["Sparks", "移动火星"],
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

@VibeComponent({ label: "粒子示例导航" })
export class ParticleControls implements GameScript {
	private current?: Node;
	private request = 0;
	private selection = createSignal<Effect>("Campfire");
	private paused = createSignal(false);
	private error = createSignal("");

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
			this.selection[1](file);
			this.paused[1](false);
		} catch (error) {
			if (request === this.request) this.error[1](String(error));
		}
	}

	onExit() {
		this.request++;
		this.current?.removeFromParent();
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
			<Show when={error()}><span style={{ color: "#ffab93" }}>{error()}</span></Show>
		</div>;
	}
}
