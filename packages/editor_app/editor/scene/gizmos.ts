export interface GizmoContext {
	readonly node: Node;
	readonly aspect: number;
	readonly handleSize: number;
}

export type SelectedGizmo = (gizmos: Gizmos, component: Component, context: GizmoContext) => void;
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
