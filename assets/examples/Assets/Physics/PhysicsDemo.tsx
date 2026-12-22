import { createSignal } from "solid-js";
import { NB3DComponent, NB3DProperty, type GameScript, type ScriptContext } from "nb3d:script";
import { Action, Back, row } from "../Common";

@NB3DComponent({ label: "刚体与碰撞器演示" })
export class PhysicsDemo implements GameScript {
	private cameraNode?: Node;
	private cameraPose?: Matrix;
	private readonly cameraTarget = new Vector3(0, 1, 0);
	private yaw = 0;
	private pitch = 0.3;
	private readonly cameraDistance = 4.6;

	@NB3DProperty(Rigidbody, { label: "球体刚体" })
	ball: Rigidbody | null = null;

	@NB3DProperty(Rigidbody, { label: "方块刚体" })
	box: Rigidbody | null = null;

	@NB3DProperty(Rigidbody, { label: "胶囊刚体" })
	capsule: Rigidbody | null = null;

	@NB3DProperty(Rigidbody, { label: "发射球体 1" })
	projectile1: Rigidbody | null = null;

	@NB3DProperty(Rigidbody, { label: "发射球体 2" })
	projectile2: Rigidbody | null = null;

	@NB3DProperty(Rigidbody, { label: "发射球体 3" })
	projectile3: Rigidbody | null = null;

	private launchCount = 0;
	private readonly hitLabel = createSignal("点击场景查看命中物体与落点");

	onStart({ camera }: ScriptContext) {
		this.cameraNode = camera.getNode();
		this.cameraPose = this.cameraNode?.local();
		this.updateView();
	}

	onExit() {
		if (this.cameraPose) this.cameraNode?.setLocal(this.cameraPose);
	}

	private updateView() {
		if (!this.cameraNode) return;
		const horizontal = Math.cos(this.pitch) * this.cameraDistance;
		const eye = new Vector3(
			this.cameraTarget.x + Math.sin(this.yaw) * horizontal,
			this.cameraTarget.y + Math.sin(this.pitch) * this.cameraDistance,
			this.cameraTarget.z - Math.cos(this.yaw) * horizontal,
		);
		this.cameraNode.lookAt(eye, this.cameraTarget);
	}

	private orbit(yaw: number, pitch: number) {
		this.yaw += yaw;
		this.pitch = Math.max(0.1, Math.min(0.32, this.pitch + pitch));
		this.updateView();
	}

	onUpdate(deltaTime: number, { camera }: ScriptContext) {
		if (Input.getMouseButtonDown(0)) {
			const ray = camera.screenPointToRay(Input.mousePosition());
			const hit = ray && Physics.raycast(ray.origin, ray.direction, 100);
			const point = hit?.point;
			this.hitLabel[1](hit && point
				? `${hit.node?.name()}  (${point.x.toFixed(2)}, ${point.y.toFixed(2)}, ${point.z.toFixed(2)})  距离 ${hit.distance.toFixed(2)} m`
				: "未命中碰撞体");
		}
		const amount = Math.min(deltaTime, 0.1) * 1.8;
		let yaw = 0, pitch = 0;
		if (Input.isKeyDown(KeyCode.A) || Input.isKeyDown(KeyCode.ArrowLeft)) yaw -= amount;
		if (Input.isKeyDown(KeyCode.D) || Input.isKeyDown(KeyCode.ArrowRight)) yaw += amount;
		if (Input.isKeyDown(KeyCode.W) || Input.isKeyDown(KeyCode.ArrowUp)) pitch -= amount;
		if (Input.isKeyDown(KeyCode.S) || Input.isKeyDown(KeyCode.ArrowDown)) pitch += amount;
		if (yaw || pitch) this.orbit(yaw, pitch);
	}

	private launch() {
		const matrix = this.cameraNode?.worldMatrix();
		if (!matrix) return;
		const origin = matrix.transformPoint(new Vector3(0, 0, 0));
		const forwardPoint = matrix.transformPoint(new Vector3(0, 0, 1));
		const rightPoint = matrix.transformPoint(new Vector3(1, 0, 0));
		const dx = forwardPoint.x - origin.x, dy = forwardPoint.y - origin.y, dz = forwardPoint.z - origin.z;
		const length = Math.hypot(dx, dy, dz) || 1;
		const forward = new Vector3(dx / length, dy / length, dz / length);
		const rx = rightPoint.x - origin.x, ry = rightPoint.y - origin.y, rz = rightPoint.z - origin.z;
		const rightLength = Math.hypot(rx, ry, rz) || 1;
		const right = new Vector3(rx / rightLength, ry / rightLength, rz / rightLength);
		const spread = this.launchCount++ % 2 === 0 ? 1 : -1;
		for (const [body, offset] of [[this.projectile1, -0.8 * spread], [this.projectile2, 0], [this.projectile3, 0.8 * spread]] as const) {
			if (!body) continue;
			body.teleport(new Vector3(
				origin.x + forward.x * 1.1 + right.x * offset,
				origin.y + forward.y * 1.1 + right.y * offset,
				origin.z + forward.z * 1.1 + right.z * offset,
			));
			body.addImpulse(new Vector3(forward.x * 4.2 + right.x * offset * 0.08,
				forward.y * 4.2 + right.y * offset * 0.08, forward.z * 4.2 + right.z * offset * 0.08));
		}
	}

	render({ openScene }: ScriptContext) {
		return <div style={{ "flex-direction": "column", gap: "8px", padding: "10px" }}>
			<div style={{ ...row, gap: "8px", "flex-wrap": "wrap" }}>
				<Back openScene={openScene} />
				<Action id="physics-launch" label="发射球体" active click={() => this.launch()} />
				<Action id="physics-impulse-ball" label="推球" click={() => this.ball?.addImpulse(new Vector3(0, 3, 1))} />
				<Action id="physics-impulse-box" label="推方块" click={() => this.box?.addImpulse(new Vector3(2, 2, 0))} />
				<Action id="physics-impulse-capsule" label="推胶囊" click={() => this.capsule?.addImpulse(new Vector3(-2, 2, 0))} />
			</div>
			<span style={{ color: "#e9f1ff", "font-size": "14px" }}>WASD 或方向键调整视角；发射球沿当前视线方向飞出。</span>
			<span style={{ color: "#ffe39a", "font-size": "14px" }}>{this.hitLabel[0]()}</span>
		</div>;
	}
}
