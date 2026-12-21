import { onDrawGizmosSelected } from "../../editor_app/editor/scene/gizmos";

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
