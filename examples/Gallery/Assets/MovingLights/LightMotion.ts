import { VibeComponent, VibeProperty, type GameScript, type ScriptContext } from "vibe:script";
import { createSignal } from "solid-js";

export const [timeScale, setTimeScale] = createSignal(1);

@VibeComponent({ id: "light-motion", label: "灯光运动" })
export class LightMotion implements GameScript {
	@VibeProperty(Number, { label: "平均转速（度/秒）", min: -180, max: 180, step: 1 })
	speed = 30;

	@VibeProperty(Number, { label: "变速幅度", min: 0, max: 1, step: 0.05 })
	variation = 0.3;

	@VibeProperty(Number, { label: "上下振幅", min: 0, max: 2, step: 0.1 })
	amplitude = 0.6;

	@VibeProperty(Number, { label: "运动周期（秒）", min: 0.5, step: 0.1 })
	period = 4;

	@VibeProperty(Number, { label: "初始相位（度）", min: 0, max: 360, step: 5 })
	phase = 0;

	private initial!: Matrix;
	private elapsed = 0;

	onStart({ node }: ScriptContext) {
		this.initial = node.local();
	}

	onUpdate(deltaTime: number, { node }: ScriptContext) {
		this.elapsed += deltaTime * timeScale();
		const rate = 2 * Math.PI / this.period;
		const phase = this.phase * Math.PI / 180;
		// 从编辑时的姿态起步。每个周期内加减速，整周期的平均转速保持不变。
		const wave = Math.sin(phase + rate * this.elapsed) - Math.sin(phase);
		const angle = (this.elapsed + this.variation * wave / rate) * this.speed * Math.PI / 180;
		const pose = Matrix.rotateY(angle).mul(this.initial);
		pose._42 += this.amplitude * wave;
		node.setLocal(pose);
	}

	onExit({ node }: ScriptContext) {
		node.setLocal(this.initial);
	}
}

@VibeComponent({ id: "ambient-pulse", label: "环境光呼吸" })
export class AmbientPulse implements GameScript {
	@VibeProperty(AmbientLight, { label: "环境光" })
	light: AmbientLight | null = null;

	@VibeProperty(Number, { label: "亮度变化幅度", min: 0, max: 1, step: 0.05 })
	depth = 0.25;

	@VibeProperty(Number, { label: "呼吸周期（秒）", min: 0.5, step: 0.1 })
	period = 10;

	private initial = 0;
	private elapsed = 0;

	onStart() {
		if (this.light) this.initial = this.light.brightness;
	}

	onUpdate(deltaTime: number) {
		if (!this.light) return;
		this.elapsed += deltaTime * timeScale();
		const wave = Math.sin(this.elapsed * 2 * Math.PI / this.period);
		this.light.brightness = this.initial * (1 + this.depth * wave);
	}

	onExit() {
		if (this.light) this.light.brightness = this.initial;
	}
}
