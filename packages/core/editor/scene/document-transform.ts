type Axis = [number, number, number];

export interface DocumentTransform {
	position?: Axis;
	rotation?: Axis;
	scale?: Axis;
	shear?: Axis;
}

const zero: Axis = [0, 0, 0];
const unit: Axis = [1, 1, 1];
const dot = (a: Axis, b: Axis) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Axis, b: Axis): Axis =>
	[a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const times = (a: Axis, s: number): Axis => [a[0] * s, a[1] * s, a[2] * s];
const sub = (a: Axis, b: Axis): Axis => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const magnitude = (a: Axis) => Math.hypot(...a);
const normalize = (a: Axis, fallback: Axis) => magnitude(a) > 1e-10 ? times(a, 1 / magnitude(a)) : fallback;
const degrees = 180 / Math.PI;

function changed(values: Axis, defaults: Axis, tolerance = 0): Axis | undefined {
	return values.some((value, index) => Math.abs(value - defaults[index]) > tolerance) ? values : undefined;
}

export function serializeTransform(m: Matrix): DocumentTransform {
	const a: Axis = [m._11, m._12, m._13], b: Axis = [m._21, m._22, m._23], c: Axis = [m._31, m._32, m._33];
	// Separate the rotation from the stretch. Reparenting under a scaled node can introduce shear.
	const direction = dot(a, cross(b, c)) < 0 ? times(a, -1) : a;
	const x = normalize(direction, normalize(cross(b, c), normalize(cross(b, [0, 0, 1]), [1, 0, 0])));
	const perpendicular = sub(b, times(x, dot(x, b)));
	const fallback = Math.abs(x[0]) < 0.8 ? cross(x, [1, 0, 0]) : cross(x, [0, 1, 0]);
	const z = normalize(cross(x, perpendicular), normalize(sub(c, times(x, dot(x, c))), normalize(fallback, [0, 0, 1])));
	const y = cross(z, x);
	const horizontal = Math.hypot(z[0], z[2]);
	const pitch = Math.atan2(-z[1], horizontal);
	const yaw = horizontal > 1e-6 ? Math.atan2(z[0], z[2]) : Math.atan2(-x[2], x[0]);
	const roll = horizontal > 1e-6 ? Math.atan2(x[1], y[1]) : 0;
	const scale: Axis = [dot(x, a), dot(y, b), dot(z, c)];
	const shear: Axis = [dot(x, b), dot(x, c), dot(y, c)];
	return {
		position: changed([m._41, m._42, m._43], zero),
		rotation: changed([pitch * degrees, yaw * degrees, roll * degrees], zero, 1e-6),
		scale: changed(scale, unit, 1e-6),
		shear: changed(shear, zero, 1e-6),
	};
}

export function composeTransform({ position = zero, rotation = zero, scale = unit, shear = zero }: DocumentTransform) {
	const [x, y, z] = rotation.map(angle => angle / degrees);
	const basis = Matrix.identity();
	[basis._11, basis._22, basis._33] = scale;
	[basis._21, basis._31, basis._32] = shear;
	return Matrix.translate(new Vector3(...position))
		.mul(Matrix.rotateY(y)).mul(Matrix.rotateX(x)).mul(Matrix.rotateZ(z)).mul(basis);
}
