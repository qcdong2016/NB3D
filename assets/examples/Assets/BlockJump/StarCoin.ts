import { NB3DComponent, NB3DProperty, type GameScript, type ScriptContext } from "nb3d:script";

@NB3DComponent({ label: "旋转星币" })
export class StarCoin implements GameScript {
	@NB3DProperty(Number, { label: "旋转速度", min: 0, step: 0.1 })
	speed = 2.7;

	private angle = 0;

	onFixedUpdate(deltaTime: number, { node }: ScriptContext) {
		this.angle += deltaTime * this.speed;
		node.euler = new Vector3(0, this.angle, 0);
	}
}
