import { createSignal, Show } from "solid-js";
import { NB3DComponent, NB3DProperty, type GameScript, type ScriptContext } from "nb3d:script";
import { Action, Back, row } from "../Common";
import { RunnerMotion } from "../RunnerMotion";

const scene = "res://Assets/BlockJump/BlockJump.scene" as const;
const totalStars = 6;

const [score, setScore] = createSignal(0);

@NB3DComponent({ label: "方块角色控制" })
export class BlockPlayer implements GameScript {
	@NB3DProperty(RunnerMotion, { label: "角色动作" })
	motion: RunnerMotion | null = null;

	@NB3DProperty(CharacterController, { label: "角色控制器" })
	controller: CharacterController | null = null;

	@NB3DProperty(Number, { label: "移动速度", min: 0, step: 0.1 })
	speed = 6;

	@NB3DProperty(Number, { label: "跳跃速度", min: 0, step: 0.1 })
	jumpSpeed = 6.2;

	private cameraNode?: Node;

	onStart({ node, camera }: ScriptContext) {
		setScore(0);
		this.cameraNode = camera.getNode() ?? undefined;
		this.updateCamera(node);
	}

	onFixedUpdate(deltaTime: number, { node }: ScriptContext) {
		const x = Input.getAxis("Horizontal");
		const z = Input.getAxis("Vertical");
		const length = Math.hypot(x, z) || 1;
		this.controller?.move(new Vector3(x / length * this.speed * deltaTime, 0, z / length * this.speed * deltaTime));
		if (Input.getButtonDown("Jump")) this.controller?.jump(this.jumpSpeed);
		if (node.position.y < -8) this.controller?.teleport(new Vector3(0, 0.92, 0));

		const grounded = this.controller?.isGrounded ?? false;
		const moving = Math.hypot(x, z) > 0.1;
		if (moving) node.euler = new Vector3(0, Math.atan2(x, z), 0);
		this.motion?.update(deltaTime, moving, grounded);
	}

	onUpdate(_deltaTime: number, { node }: ScriptContext) {
		this.updateCamera(node);
	}

	onTriggerEnter(other: Node) {
		if (!other.name().startsWith("星币-") || !other.parent()) return;
		other.removeFromParent();
		setScore(value => Math.min(totalStars, value + 1));
	}

	private updateCamera(node: Node) {
		if (!this.cameraNode) return;
		const p = node.position;
		const eye = new Vector3(p.x + 7.5, p.y + 6.5, p.z - 9.5);
		this.cameraNode.lookAt(eye, new Vector3(p.x, p.y + 0.35, p.z + 1.1));
	}

	render({ openScene }: ScriptContext) {
		const won = () => score() >= totalStars;
		return <div style={{
			width: "100%", height: "100%", padding: "12px", "flex-direction": "column",
			"justify-content": "space-between", color: "#f2f6ff",
		}}>
			<div style={{ ...row, "justify-content": "space-between", "align-items": "flex-start" }}>
				<div style={{ "flex-shrink": 0, padding: "9px", "border-radius": "10px", "background-color": "#101a2bdd" }}>
					<span style={{ color: "#ffe07a", "font-size": "19px", "white-space": "nowrap" }}>{`★ ${score()} / ${totalStars}`}</span>
				</div>
				<Back openScene={openScene} />
			</div>
			<Show when={won()}>
				<div style={{ "align-self": "center", "align-items": "center", gap: "10px", padding: "20px", "border-radius": "12px", "background-color": "#101a2dee" }}>
					<span style={{ color: "#ffe07a", "font-size": "26px" }}>寻星成功！</span>
					<span style={{ color: "#d7e4f5" }}>所有星币都收集到了。</span>
					<Action id="block-jump-restart" label="再玩一次" active click={() => openScene(scene)} />
				</div>
			</Show>
			<div style={{
				"align-self": "center", "align-items": "center", "max-width": "100%", gap: "4px",
				padding: "10px", "border-radius": "8px", "background-color": "#101a2ddd",
			}}>
				<span style={{ color: "#f2f6ff", "font-size": "14px" }}>WASD 移动 · Space 跳跃</span>
				<span style={{ color: "#c6d3e5", "font-size": "13px", "white-space": "normal" }}>空中可转向，落下后回到起点。</span>
			</div>
		</div>;
	}
}
