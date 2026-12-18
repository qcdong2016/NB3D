import { createSignal } from "solid-js";
import { VibeComponent, VibeProperty, type GameScript, type ScriptContext } from "vibe:script";
import { Understory } from "./Understory";
import { RobotRig } from "../BlockJump/RobotRig";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

@VibeComponent({ label: "森林机器人" })
export class Forest implements GameScript {
	@VibeProperty(Terrain, { label: "地形" })
	terrain: Terrain | null = null;

	@VibeProperty(StaticMeshRenderer, { label: "溪流" })
	river: StaticMeshRenderer | null = null;

	@VibeProperty(LODGroup, { label: "溪石" })
	cobble: LODGroup | null = null;

	@VibeProperty(LODGroup, { label: "断岩" })
	crag: LODGroup | null = null;

	@VibeProperty(LODGroup, { label: "羊茅草" })
	fescue: LODGroup | null = null;

	private understory?: Understory;
	private previousShader?: MaterialKind;
	private readonly fps = createSignal("—");
	private sampleStart = 0;
	private frames = 0;
	private rig?: RobotRig;
	private yaw = 0;
	private pitch = 0.28;
	private stride = 0;
	private jumpHeight = 0;
	private velocity = 0;
	private distance = 5.6;

	onStart({ node, camera, root }: ScriptContext) {
		const surface = this.river?.material(0);
		if (surface) {
			this.previousShader = surface.kind;
			surface.kind = MaterialKind.River;
		}
		// Keep the channel banks at full resolution around the player.
		this.terrain?.setLod(2, 520);
		if (this.terrain && this.fescue && this.cobble && this.crag) {
			this.understory = new Understory(root, this.terrain, this.fescue, this.cobble, this.crag);
			this.understory.update(node.position);
		}
		this.rig = new RobotRig(node);
		this.sampleStart = Date.now();
		this.follow(node.position, camera, 0);
	}

	private ground(x: number, z: number): number {
		return this.terrain?.sampleSurface(x, z)[0] ?? 0;
	}

	onFixedUpdate(dt: number, { node, openScene }: ScriptContext) {
		if (Input.isKeyPressed(KeyCode.B)) openScene("res://Assets/Gallery.scene");
		const terrain = this.terrain;
		if (!terrain) return;
		const turn = Number(Input.isKeyDown(KeyCode.E)) - Number(Input.isKeyDown(KeyCode.Q));
		this.yaw += turn * dt * 2.2;
		const right = Input.getAxis("Horizontal"), forward = Input.getAxis("Vertical");
		const speed = Input.isKeyDown(KeyCode.LeftShift) || Input.isKeyDown(KeyCode.RightShift) ? 14 : 6;
		const step = speed * dt / Math.max(1, Math.hypot(right, forward));
		const dx = (right * Math.cos(this.yaw) + forward * Math.sin(this.yaw)) * step;
		const dz = (forward * Math.cos(this.yaw) - right * Math.sin(this.yaw)) * step;
		const p = node.position;
		let x = p.x + dx, z = p.z + dz;
		const trees = terrain.nearbyTrees(x, z, 2);
		for (let i = 0; i < trees.length; i += 3) {
			const ox = x - trees[i], oz = z - trees[i + 1];
			const radius = 0.39 + 0.31 * trees[i + 2];
			const distance = Math.hypot(ox, oz);
			if (distance >= radius) continue;
			x = trees[i] + (distance ? ox / distance : 1) * radius;
			z = trees[i + 1] + (distance ? oz / distance : 0) * radius;
		}
		const next = new Vector3(x, 0, z);
		this.understory?.avoidRocks(next);
		x = next.x;
		z = next.z;
		const origin = terrain.getNode()!.position;
		x = clamp(x, origin.x + 7, origin.x + terrain.cellsX() * terrain.spacing() - 7);
		z = clamp(z, origin.z + 7, origin.z + terrain.cellsZ() * terrain.spacing() - 7);
		if (!this.jumpHeight && Input.getButtonDown("Jump")) this.velocity = 7;
		this.velocity -= 18 * dt;
		this.jumpHeight = Math.max(0, this.jumpHeight + this.velocity * dt);
		if (!this.jumpHeight) this.velocity = 0;
		const moved = Math.hypot(x - p.x, z - p.z);
		node.position = new Vector3(x, this.ground(x, z) + 0.92 + this.jumpHeight, z);
		if (dx || dz) node.euler = new Vector3(0, Math.atan2(-dx, -dz), 0);
		this.stride += moved * (speed > 6 ? 1.1 : 1.75);
		this.rig?.pose(moved > 0.001 ? Math.sin(this.stride) * 0.72 : 0, !this.jumpHeight);
	}

	private follow(p: Vector3, camera: Camera, dt: number) {
		const dx = -Math.sin(this.yaw), dz = -Math.cos(this.yaw);
		const trees = this.terrain?.nearbyTrees(p.x, p.z, 8) ?? [];
		let limit = 5.6;
		for (let i = 0; i < trees.length; i += 3) {
			const x = trees[i] - p.x, z = trees[i + 1] - p.z;
			const along = x * dx + z * dz;
			const across = Math.abs(x * dz - z * dx);
			const radius = 0.34 + trees[i + 2] * 0.45;
			if (along > 0 && across < radius)
				limit = Math.min(limit, Math.max(0.85, along - Math.sqrt(radius * radius - across * across)));
		}
		this.distance = Math.min(limit, this.distance + dt * 6);
		const x = p.x + dx * this.distance, z = p.z + dz * this.distance;
		const y = Math.max(this.ground(x, z) + 0.6, p.y + 0.67 + this.distance * Math.tan(this.pitch));
		camera.getNode()?.lookAt(new Vector3(x, y, z), new Vector3(p.x, p.y + 0.45, p.z));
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
		const surface = this.river?.material(0);
		if (surface && this.previousShader !== undefined) surface.kind = this.previousShader;
		this.understory?.clear();
	}

	render() {
		return <div style={{ width: "100%", "align-items": "flex-end", padding: "12px" }}>
			<span style={{ "background-color": "#08140cbb", color: "#ecffd6", "border-radius": "5px",
				padding: "7px", "font-size": "14px" }}>{`${this.fps[0]()} FPS`}</span>
		</div>;
	}
}
