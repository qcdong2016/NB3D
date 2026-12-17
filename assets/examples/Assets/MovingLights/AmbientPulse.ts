import { VibeComponent, VibeProperty, type GameScript } from "vibe:script";
import { timeScale } from "./LightMotion";

@VibeComponent({ label: "环境光呼吸" })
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
