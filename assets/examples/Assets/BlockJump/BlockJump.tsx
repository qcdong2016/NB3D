import { createSignal, Show } from "solid-js";
import { VibeComponent, VibeProperty, type GameScript, type ScriptContext } from "vibe:script";
import { Action, Back, row } from "../Common";

const scene = "res://Assets/BlockJump/BlockJump.scene" as const;
const totalStars = 6;

function setEuler(node: Node | undefined, euler: Vector3) {
	if (node) node.euler = euler;
}

function findNode(root: Node, path: string): Node | undefined {
	let current: Node | undefined = root;
	for (const name of path.split("/")) {
		current = current && Array.from({ length: current.childCount() }, (_, i) => current!.child(i))
			.find(child => child?.name() === name);
	}
	return current;
}
const [score, setScore] = createSignal(0);

@VibeComponent({ id: "block-player", label: "方块角色控制" })
export class BlockPlayer implements GameScript {
	@VibeProperty(CharacterController, { label: "角色控制器" })
	controller: CharacterController | null = null;

	@VibeProperty(Number, { label: "移动速度", min: 0, step: 0.1 })
	speed = 6;

	@VibeProperty(Number, { label: "跳跃速度", min: 0, step: 0.1 })
	jumpSpeed = 6.2;

	private elapsed = 0;
	private cameraNode?: Node;
	private leftArm?: Node;
	private rightArm?: Node;
	private leftLeg?: Node;
	private rightLeg?: Node;
	private leftElbow?: Node;
	private rightElbow?: Node;
	private leftKnee?: Node;
	private rightKnee?: Node;

	onStart({ node, camera }: ScriptContext) {
		setScore(0);
		this.cameraNode = camera.getNode() ?? undefined;
		this.leftArm = findNode(node, "Visual/LeftArmPivot") ?? undefined;
		this.rightArm = findNode(node, "Visual/RightArmPivot") ?? undefined;
		this.leftElbow = findNode(node, "Visual/LeftArmPivot/LeftElbow") ?? undefined;
		this.rightElbow = findNode(node, "Visual/RightArmPivot/RightElbow") ?? undefined;
		this.leftLeg = findNode(node, "Visual/LeftLegPivot") ?? undefined;
		this.rightLeg = findNode(node, "Visual/RightLegPivot") ?? undefined;
		this.leftKnee = findNode(node, "Visual/LeftLegPivot/LeftKnee") ?? undefined;
		this.rightKnee = findNode(node, "Visual/RightLegPivot/RightKnee") ?? undefined;
		this.updateCamera(node);
	}

	onFixedUpdate(deltaTime: number, { node }: ScriptContext) {
		this.elapsed += deltaTime;
		const x = Input.getAxis("Horizontal");
		const z = Input.getAxis("Vertical");
		const length = Math.hypot(x, z) || 1;
		this.controller?.move(new Vector3(x / length * this.speed * deltaTime, 0, z / length * this.speed * deltaTime));
		if (Input.getButtonDown("Jump")) this.controller?.jump(this.jumpSpeed);
		if (node.position.y < -8) this.controller?.teleport(new Vector3(0, 0.92, 0));

		const grounded = this.controller?.isGrounded ?? false;
		const moving = Math.hypot(x, z) > 0.1;
		const swing = moving && grounded ? Math.sin(this.elapsed * 10) * 0.62 : 0;
		const airborne = !grounded;
		setEuler(this.leftArm, new Vector3(airborne ? -0.72 : -swing * 0.78, 0, 0));
		setEuler(this.rightArm, new Vector3(airborne ? -0.72 : swing * 0.78, 0, 0));
		setEuler(this.leftElbow, new Vector3(airborne ? -0.42 : Math.max(0, swing) * 0.35, 0, 0));
		setEuler(this.rightElbow, new Vector3(airborne ? -0.42 : Math.max(0, -swing) * 0.35, 0, 0));
		setEuler(this.leftLeg, new Vector3(airborne ? -0.4 : swing, 0, 0));
		setEuler(this.rightLeg, new Vector3(airborne ? -0.4 : -swing, 0, 0));
		setEuler(this.leftKnee, new Vector3(airborne ? 0.68 : Math.max(0, -swing) * 0.55, 0, 0));
		setEuler(this.rightKnee, new Vector3(airborne ? 0.68 : Math.max(0, swing) * 0.55, 0, 0));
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
				<div style={{ ...row, padding: "9px", gap: "12px", "border-radius": "10px", "background-color": "#101a2bdd" }}>
					<span style={{ color: "#ffe07a", "font-size": "19px" }}>★ {score()} / {totalStars}</span>
					<span style={{ color: "#c6d3e5", "font-size": "13px" }}>WASD 移动 · Space 跳跃</span>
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
			<div style={{ "align-self": "center", "padding": "8px 12px", "border-radius": "8px", "background-color": "#101a2dcc", color: "#c6d3e5", "font-size": "13px" }}>
				落下去会回到起点；跳跃途中也可以控制方向。
			</div>
		</div>;
	}
}

@VibeComponent({ id: "star-coin", label: "旋转星币" })
export class StarCoin implements GameScript {
	@VibeProperty(Number, { label: "旋转速度", min: 0, step: 0.1 })
	speed = 2.7;

	private angle = 0;

	onFixedUpdate(deltaTime: number, { node }: ScriptContext) {
		this.angle += deltaTime * this.speed;
		node.euler = new Vector3(0, this.angle, 0);
	}
}
