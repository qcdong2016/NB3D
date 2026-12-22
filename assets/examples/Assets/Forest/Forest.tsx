import { createSignal } from "solid-js";
import { NB3DComponent, NB3DProperty, type GameScript, type ScriptContext } from "nb3d:script";
import { Understory } from "./Understory";
import { RunnerMotion } from "../RunnerMotion";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

@NB3DComponent({ label: "森林角色" })
export class Forest implements GameScript {
	@NB3DProperty(RunnerMotion, { label: "角色动作" })
	motion: RunnerMotion | null = null;

	@NB3DProperty(Terrain, { label: "地形" })
	terrain: Terrain | null = null;

	@NB3DProperty(CharacterController, { label: "角色控制器" })
	controller: CharacterController | null = null;

	@NB3DProperty(LODGroup, { label: "羊茅草" })
	fescue: LODGroup | null = null;

	private understory?: Understory;
	private readonly fps = createSignal("—");
	private sampleStart = 0;
	private frames = 0;
	private yaw = 0.61;
	private pitch = 0.115;
	private zoomDistance = 5.6;
	private distance = this.zoomDistance;

	onStart({ node, camera, root }: ScriptContext) {
		// Keep the channel banks at full resolution around the player.
		this.terrain?.setLod(3, 260);
		if (this.terrain && this.fescue) {
			this.understory = new Understory(root, this.terrain, this.fescue);
			this.understory.update(node.position);
		}
		this.sampleStart = Date.now();
		this.follow(node.position, camera, 0);
	}

	onFixedUpdate(dt: number, { node, openScene }: ScriptContext) {
		if (Input.isKeyPressed(KeyCode.B)) openScene("res://Assets/Gallery.scene");
		const terrain = this.terrain, controller = this.controller;
		if (!terrain || !controller) return;
		const turn = Number(Input.isKeyDown(KeyCode.E)) - Number(Input.isKeyDown(KeyCode.Q));
		this.yaw += turn * dt * 2.2;
		const right = Input.getAxis("Horizontal"), forward = Input.getAxis("Vertical");
		const speed = Input.isKeyDown(KeyCode.LeftShift) || Input.isKeyDown(KeyCode.RightShift) ? 14 : 6;
		const step = speed * dt / Math.max(1, Math.hypot(right, forward));
		const dx = (right * Math.cos(this.yaw) + forward * Math.sin(this.yaw)) * step;
		const dz = (forward * Math.cos(this.yaw) - right * Math.sin(this.yaw)) * step;
		const p = node.position;
		const origin = terrain.getNode()!.position;
		const x = clamp(p.x + dx, origin.x + 7, origin.x + terrain.cellsX() * terrain.spacing() - 7);
		const z = clamp(p.z + dz, origin.z + 7, origin.z + terrain.cellsZ() * terrain.spacing() - 7);
		controller.move(new Vector3(x - p.x, 0, z - p.z));
		if (Input.getButtonDown("Jump")) controller.jump(7);
		if (dx || dz) node.euler = new Vector3(0, Math.atan2(dx, dz), 0);
		this.motion?.update(dt, Boolean(dx || dz), controller.isGrounded, speed > 6);
	}

	private follow(p: Vector3, camera: Camera, dt: number) {
		const target = new Vector3(p.x, p.y + 0.45, p.z);
		const dir = new Vector3(-Math.sin(this.yaw), Math.tan(this.pitch) + 0.22 / this.zoomDistance, -Math.cos(this.yaw));
		const length = Math.hypot(1, dir.y);
		// Cast against scenery only, excluding the character's own capsule.
		const hit = Physics.raycast(target, dir, this.zoomDistance * length, 1, false);
		const limit = hit ? Math.max(0.25, (hit.distance - 0.25) / length) : this.zoomDistance;
		this.distance = Math.min(limit, this.distance + dt * 10);
		camera.getNode()?.lookAt(new Vector3(target.x + dir.x * this.distance,
			target.y + dir.y * this.distance, target.z + dir.z * this.distance), target);
	}

	onUpdate(dt: number, { camera, node }: ScriptContext) {
		if (Input.isMouseButtonDown(MouseButton.Right)) {
			const delta = Input.mouseDelta();
			this.yaw += delta.x * 0.005;
			this.pitch = clamp(this.pitch + delta.y * 0.004, -0.14, 0.95);
		}
		this.understory?.update(node.position);
		this.follow(node.position, camera, dt);
		this.frames++;
		const now = Date.now();
		const elapsed = now - this.sampleStart;
		if (elapsed >= 500) {
			this.fps[1](String(Math.round(this.frames * 1000 / elapsed)));
			this.sampleStart = now;
			this.frames = 0;
		}
	}

	onExit() {
		this.understory?.clear();
	}

	render() {
		return <div onWheel={event => {
			this.zoomDistance = clamp(this.zoomDistance * Math.exp(event.deltaY * 0.003), 2, 18);
			event.preventDefault();
		}} style={{ width: "100%", height: "100%", "pointer-events": "auto", "align-items": "flex-end", padding: "12px" }}>
			<span style={{ "background-color": "#08140cbb", color: "#ecffd6", "border-radius": "5px",
				padding: "7px", "font-size": "14px" }}>{`${this.fps[0]()} FPS`}</span>
		</div>;
	}
}
