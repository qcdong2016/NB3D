export interface GizmoContext {
	readonly node: Node;
	readonly aspect: number;
	readonly handleSize: number;
}

type SelectedGizmo = (gizmos: Gizmos, component: Component, context: GizmoContext) => void;
const drawers = new Map<string, Set<SelectedGizmo>>();

export function onDrawGizmosSelected(type: string, draw: SelectedGizmo): () => void {
	let callbacks = drawers.get(type);
	if (!callbacks) drawers.set(type, callbacks = new Set());
	callbacks.add(draw);
	return () => { callbacks.delete(draw); };
}

export function drawSelectedGizmos(gizmos: Gizmos, context: GizmoContext) {
	const { node } = context;
	const world = node.worldMatrix();

	for (let i = 0; i < node.componentCount(); i++) {
		const type = node.componentType(i);
		const callbacks = drawers.get(type);
		if (!callbacks?.size) continue;
		const component = node.component(i);
		if (!component) continue;
		for (const draw of callbacks) {
			gizmos.matrix = world;
			gizmos.color = new Color(1, 0.78, 0.18);
			gizmos.depthTest = false;
			draw(gizmos, component, context);
		}
	}
}

const drawMeshBounds: SelectedGizmo = (gizmos, component) => {
	gizmos.drawWireBounds((component as StaticMeshRenderer | SkinnedMeshRenderer).localBounds());
};
onDrawGizmosSelected("LODGroup", drawMeshBounds);
onDrawGizmosSelected("StaticMeshRenderer", drawMeshBounds);
onDrawGizmosSelected("SkinnedMeshRenderer", drawMeshBounds);

onDrawGizmosSelected("BoxCollider", (gizmos, component) => {
	const collider = component as BoxCollider;
	gizmos.drawWireCube(collider.center, collider.size);
});

onDrawGizmosSelected("SphereCollider", (gizmos, component) => {
	const collider = component as SphereCollider;
	gizmos.drawWireSphere(collider.center, collider.radius);
});

onDrawGizmosSelected("CapsuleCollider", (gizmos, component) => {
	const collider = component as CapsuleCollider;
	const halfCylinder = Math.max(collider.height * 0.5 - collider.radius, 0.001);
	const bottom = new Vector3(collider.center.x, collider.center.y - halfCylinder, collider.center.z);
	const top = new Vector3(collider.center.x, collider.center.y + halfCylinder, collider.center.z);
	gizmos.drawWireSphere(bottom, collider.radius);
	gizmos.drawWireSphere(top, collider.radius);
	for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
		gizmos.drawLine(new Vector3(bottom.x + x * collider.radius, bottom.y, bottom.z + z * collider.radius),
			new Vector3(top.x + x * collider.radius, top.y, top.z + z * collider.radius));
	}
});

onDrawGizmosSelected("Camera", (gizmos, component, { aspect }) => {
	const camera = component as Camera;
	gizmos.color = new Color(0.55, 0.85, 1);
	gizmos.drawFrustum(new Vector3(), camera.fov, camera.nearClip, camera.farClip, aspect);
});

function useLightTransform(gizmos: Gizmos) {
	const world = gizmos.matrix;
	const forward = new Vector3(world._31, world._32, world._33);
	const length = Math.hypot(forward.x, forward.y, forward.z);
	const position = new Vector3(world._41, world._42, world._43);
	gizmos.matrix = Matrix.translate(position);
	if (length > 0) {
		// Match the engine's normalized light direction and world-space light range.
		const direction = new Vector3(forward.x / length, forward.y / length, forward.z / length);
		const up = Math.abs(direction.y) > 0.999 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0);
		gizmos.matrix = Matrix.lookAt(position, new Vector3(position.x + direction.x,
			position.y + direction.y, position.z + direction.z), up).inverse();
	}
}

onDrawGizmosSelected("AmbientLight", (gizmos, _light, { handleSize }) => {
	useLightTransform(gizmos);
	gizmos.drawWireSphere(new Vector3(), handleSize * 0.35);
});
onDrawGizmosSelected("DirectionalLight", (gizmos, _light, { handleSize }) => {
	useLightTransform(gizmos);
	gizmos.drawRay(new Vector3(), new Vector3(0, 0, handleSize * 1.6));
	for (const x of [-0.25, 0.25]) {
		gizmos.drawLine(new Vector3(), new Vector3(x * handleSize, 0, -handleSize * 0.35));
		gizmos.drawLine(new Vector3(0, 0, handleSize * 1.6), new Vector3(x * handleSize, 0, handleSize * 1.15));
	}
});
onDrawGizmosSelected("PointLight", (gizmos, component) => {
	const world = gizmos.matrix;
	gizmos.matrix = Matrix.translate(new Vector3(world._41, world._42, world._43));
	gizmos.drawWireSphere(new Vector3(), (component as PointLight).range);
});
onDrawGizmosSelected("SpotLight", (gizmos, component) => {
	const light = component as SpotLight;
	useLightTransform(gizmos);
	const origin = new Vector3();
	const inner = Math.min(light.innerAngle, light.outerAngle);
	const outer = Math.max(light.innerAngle, light.outerAngle);
	gizmos.drawWireCone(origin, outer, light.range);
	if (inner < outer) gizmos.drawWireCone(origin, inner, light.range);
});

onDrawGizmosSelected("ParticleSystem", (gizmos, component) => {
	const system = component as ParticleSystem;
	if (!system.shapeEnabled) return;
	const center = system.offset;
	if (system.shape === ParticleShape.Box) gizmos.drawWireCube(center, system.boxSize);
	else if (system.shape === ParticleShape.Sphere || system.shape === ParticleShape.Hemisphere)
		gizmos.drawWireSphere(center, system.radius);
	else if (system.shape !== ParticleShape.Point) {
		gizmos.drawWireCircle(center, system.radius);
		if (system.shape !== ParticleShape.Cone) return;
		const tilt = system.angle * Math.PI / 180;
		const radius = system.radius + Math.sin(tilt);
		const y = center.y + Math.cos(tilt);
		gizmos.drawWireCircle(new Vector3(center.x, y, center.z), radius);
		for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
			gizmos.drawLine(new Vector3(center.x + x * system.radius, center.y, center.z + z * system.radius),
				new Vector3(center.x + x * radius, y, center.z + z * radius));
		}
	}
});
