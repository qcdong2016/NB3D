import { onDrawGizmosSelected } from "../../editor_app/editor/scene/gizmos";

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
