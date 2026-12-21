import { NB3DComponent, NB3DProperty, type GameScript, type ScriptContext } from "nb3d:script";
import { createSignal } from "solid-js";

export const [timeScale, setTimeScale] = createSignal(1);

@NB3DComponent({ label: "灯光运动" })
export class LightMotion implements GameScript {
	@NB3DProperty(Number, { label: "平均转速（度/秒）", min: -180, max: 180, step: 1 })
	speed = 30;

	@NB3DProperty(Number, { label: "变速幅度", min: 0, max: 1, step: 0.05 })
	variation = 0.3;

	@NB3DProperty(Number, { label: "上下振幅", min: 0, max: 2, step: 0.1 })
	amplitude = 0.6;

	@NB3DProperty(Number, { label: "运动周期（秒）", min: 0.5, step: 0.1 })
	period = 4;

	@NB3DProperty(Number, { label: "初始相位（度）", min: 0, max: 360, step: 5 })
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
