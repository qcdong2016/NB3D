import { VibeComponent, type GameScript, type ScriptContext } from "vibe:script";

@VibeComponent({ label: "移动火星发射器" })
export class Orbit implements GameScript {
	onUpdate(_delta: number, { node }: ScriptContext) {
		const system = node.component(0);
		if (!(system instanceof ParticleSystem)) return;
		const t = system.elapsed() * 1.8;
		node.position = new Vector3(2.8 * Math.sin(t), 0.9 * Math.sin(2 * t), Math.cos(t));
	}
}
