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
	const { node, handleSize } = context;
	const world = node.worldMatrix();
	const axes = Matrix.identity();
	const x = Math.hypot(world._11, world._12, world._13) || 1;
	const y = Math.hypot(world._21, world._22, world._23) || 1;
	const z = Math.hypot(world._31, world._32, world._33) || 1;
	axes._11 = world._11 / x; axes._12 = world._12 / x; axes._13 = world._13 / x;
	axes._21 = world._21 / y; axes._22 = world._22 / y; axes._23 = world._23 / y;
	axes._31 = world._31 / z; axes._32 = world._32 / z; axes._33 = world._33 / z;
	axes._41 = world._41; axes._42 = world._42; axes._43 = world._43;

	const origin = new Vector3();
	gizmos.matrix = axes;
	gizmos.depthTest = false;
	gizmos.color = new Color(1, 0.25, 0.25);
	gizmos.drawRay(origin, new Vector3(handleSize, 0, 0));
	gizmos.color = new Color(0.35, 1, 0.35);
	gizmos.drawRay(origin, new Vector3(0, handleSize, 0));
	gizmos.color = new Color(0.35, 0.65, 1);
	gizmos.drawRay(origin, new Vector3(0, 0, handleSize));

	for (let i = 0; i < node.componentCount(); i++) {
		const type = node.componentType(i);
		const callbacks = drawers.get(type);
		if (!callbacks?.size) continue;
		const component = node.component(i);
		if (!component) continue;
		for (const draw of callbacks) {
			gizmos.matrix = node.worldMatrix();
			gizmos.color = new Color(1, 0.78, 0.18);
			gizmos.depthTest = false;
			draw(gizmos, component, context);
		}
	}
}

const drawMeshBounds: SelectedGizmo = (gizmos, component) => {
	gizmos.drawWireBounds((component as InstancedMeshDrawable | SkinMeshDrawable).localBounds());
};
onDrawGizmosSelected("InstancedMeshDrawable", drawMeshBounds);
onDrawGizmosSelected("SkinMeshDrawable", drawMeshBounds);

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
