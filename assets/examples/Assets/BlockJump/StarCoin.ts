import { VibeComponent, VibeProperty, type GameScript, type ScriptContext } from "vibe:script";

@VibeComponent({ label: "旋转星币" })
export class StarCoin implements GameScript {
	@VibeProperty(Number, { label: "旋转速度", min: 0, step: 0.1 })
	speed = 2.7;

	private angle = 0;

	onFixedUpdate(deltaTime: number, { node }: ScriptContext) {
		this.angle += deltaTime * this.speed;
		node.euler = new Vector3(0, this.angle, 0);
	}
}
