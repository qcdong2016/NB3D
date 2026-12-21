import { NB3DComponent, NB3DProperty, type GameScript, type ScriptContext } from "nb3d:script";
import { timeScale } from "./LightMotion";

@NB3DComponent({ label: "环境光呼吸" })
export class AmbientPulse implements GameScript {
	@NB3DProperty(Number, { label: "亮度变化幅度", min: 0, max: 1, step: 0.05 })
	depth = 0.25;

	@NB3DProperty(Number, { label: "呼吸周期（秒）", min: 0.5, step: 0.1 })
	period = 10;

	private initial = 0;
	private elapsed = 0;

	onStart({ renderSettings }: ScriptContext) {
		this.initial = renderSettings.ambientIntensity;
	}

	onUpdate(deltaTime: number, { renderSettings }: ScriptContext) {
		this.elapsed += deltaTime * timeScale();
		const wave = Math.sin(this.elapsed * 2 * Math.PI / this.period);
		renderSettings.ambientIntensity = this.initial * (1 + this.depth * wave);
	}

	onExit({ renderSettings }: ScriptContext) {
		renderSettings.ambientIntensity = this.initial;
	}
}
