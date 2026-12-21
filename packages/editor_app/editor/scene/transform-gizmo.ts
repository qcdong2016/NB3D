export type TransformTool = "view" | "move" | "rotate" | "scale" | "transform";
type Operation = "move" | "rotate" | "scale";
type Axis = 0 | 1 | 2;
type Point = { x: number; y: number };
type Line = [Vector3, Vector3];
type Triangle = [Vector3, Vector3, Vector3];

interface Handle {
	id: string;
	operation: Operation;
	axis: Axis;
	plane?: Axis;
	lines: Line[];
	faces: Triangle[];
}

const axes = [0, 1, 2] as const;
const vec = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const add = (a: Vector3, b: Vector3) => vec(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a: Vector3, b: Vector3) => vec(a.x - b.x, a.y - b.y, a.z - b.z);
const mul = (v: Vector3, n: number) => vec(v.x * n, v.y * n, v.z * n);
const dot = (a: Vector3, b: Vector3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vector3, b: Vector3) => vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const normalized = (v: Vector3) => mul(v, 1 / (Math.hypot(v.x, v.y, v.z) || 1));
const origin = (m: Matrix) => vec(m._41, m._42, m._43);
const basis = (m: Matrix) => [vec(m._11, m._12, m._13), vec(m._21, m._22, m._23), vec(m._31, m._32, m._33)] as const;
const worldAxes = () => [vec(1), vec(0, 1), vec(0, 0, 1)] as const;
const colors = [[0.98, 0.29, 0.36], [0.53, 0.87, 0.29], [0.30, 0.64, 1]] as const;
const radius = 64;
const ringSteps = 48;

export class ViewportCamera {
	private readonly eye: Vector3;
	private readonly view: Matrix;
	private readonly focal: number;
	readonly forward: Vector3;

	constructor(private readonly world: Matrix, fov: number, private readonly near: number,
		private readonly far: number, private readonly width: number, private readonly height: number) {
		this.eye = origin(world);
		this.view = world.inverse();
		this.forward = normalized(basis(world)[2]);
		this.focal = height / (2 * Math.tan(fov / 2));
	}

	unitsPerPixel(point: Vector3) {
		const depth = this.view.transformPoint(point).z;
		return depth > this.near && depth < this.far ? depth / this.focal : undefined;
	}

	project(point: Vector3): Point | undefined {
		const p = this.view.transformPoint(point);
		if (p.z <= this.near || p.z >= this.far) return;
		return { x: this.width / 2 + p.x * this.focal / p.z, y: this.height / 2 - p.y * this.focal / p.z };
	}

	planePoint(pointer: Point, pivot: Vector3, normal: Vector3) {
		const direction = sub(this.world.transformPoint(vec((pointer.x - this.width / 2) / this.focal,
			(this.height / 2 - pointer.y) / this.focal, 1)), this.eye);
		const divisor = dot(direction, normal);
		if (Math.abs(divisor) < 1e-5) return;
		const t = dot(sub(pivot, this.eye), normal) / divisor;
		if (t > 0 && Number.isFinite(t)) return add(this.eye, mul(direction, t));
	}
}

function quad(handle: Handle, a: Vector3, b: Vector3, c: Vector3, d: Vector3) {
	handle.faces.push([a, b, c], [a, c, d]);
}

function edgeDistance(p: Point, a: Point, b: Point) {
	const dx = b.x - a.x, dy = b.y - a.y;
	const length = Math.hypot(dx, dy);
	const t = length > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (length * length))) : 0;
	return { distance: Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t),
		tangent: length > 0 ? { x: dx / length, y: dy / length } : undefined };
}

function inside(p: Point, a: Point, b: Point, c: Point) {
	const side = (u: Point, v: Point, w: Point) => (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
	const area = side(a, b, c);
	return Math.abs(area) > 0.5 && [side(a, b, p), side(b, c, p), side(c, a, p)].every(value => value * area >= 0);
}

export interface TransformDrag {
	update(pointer: Point): Matrix | undefined;
	readonly original: Matrix;
}

export class TransformGizmo {
	private readonly pivot: Vector3;
	private readonly directions: readonly [Vector3, Vector3, Vector3];
	private readonly size: number;
	private readonly handles: Handle[] = [];

	constructor(private readonly node: Node, private readonly camera: ViewportCamera, tool: TransformTool) {
		const world = node.worldMatrix();
		this.pivot = origin(world);
		this.directions = tool === "scale" ? [normalized(basis(world)[0]), normalized(basis(world)[1]),
			normalized(basis(world)[2])] : worldAxes();
		this.size = (camera.unitsPerPixel(this.pivot) ?? 0) * radius;
		if (!Number.isFinite(this.size) || this.size <= 0 || tool === "view") return;

		for (const axis of axes) {
			if (tool === "move" || tool === "transform") this.addAxis("move", axis);
			if (tool === "scale") this.addAxis("scale", axis);
			if (tool === "rotate" || tool === "transform") this.addRing(axis, tool === "transform" ? 0.72 : 1);
			if (tool === "move" || tool === "scale" || tool === "transform") this.addPlane(tool === "scale" ? "scale" : "move", axis);
		}
	}

	private point(axis: Axis, u: number, v = 0, w = 0) {
		const [a, b, c] = [this.directions[axis], this.directions[(axis + 1) % 3], this.directions[(axis + 2) % 3]];
		return add(this.pivot, mul(add(add(mul(a, u), mul(b, v)), mul(c, w)), this.size));
	}

	private addAxis(operation: "move" | "scale", axis: Axis) {
		const tip = this.point(axis, 1.12);
		const handle: Handle = { id: operation + axis, operation, axis,
			lines: [[this.point(axis, 0.12), this.point(axis, 0.95)]], faces: [] };
		if (dot(this.directions[axis], this.directions[axis]) < 0.5) return;

		if (operation === "move") {
			for (let i = 0; i < 12; i++) {
				const edge = (j: number) => this.point(axis, 0.88, Math.cos(j * Math.PI / 6) * 0.075, Math.sin(j * Math.PI / 6) * 0.075);
				const a = edge(i), b = edge(i + 1);
				handle.faces.push([tip, a, b], [this.point(axis, 0.88), b, a]);
			}
		} else {
			const face = (u: number) => [[-1, -1], [1, -1], [1, 1], [-1, 1]]
				.map(([v, w]) => this.point(axis, u, v * 0.075, w * 0.075));
			const a = face(0.91), b = face(1.06);
			quad(handle, a[0], a[1], a[2], a[3]);
			quad(handle, b[0], b[1], b[2], b[3]);
			for (let i = 0; i < 4; i++) quad(handle, a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]);
		}
		this.handles.push(handle);
	}

	private addRing(axis: Axis, size: number) {
		const handle: Handle = { id: "rotate" + axis, operation: "rotate", axis, lines: [], faces: [] };
		const point = (i: number) => this.point(axis, 0, Math.cos(i * Math.PI * 2 / ringSteps) * size,
			Math.sin(i * Math.PI * 2 / ringSteps) * size);
		let previous = point(0);
		for (let i = 1; i <= ringSteps; i++) {
			const next = point(i);
			handle.lines.push([previous, next]);
			previous = next;
		}
		this.handles.push(handle);
	}

	private addPlane(operation: "move" | "scale", normal: Axis) {
		const axis = ((normal + 1) % 3) as Axis, plane = ((normal + 2) % 3) as Axis;
		if (Math.abs(dot(normalized(cross(this.directions[axis], this.directions[plane])), this.camera.forward)) < 0.12) return;
		const a = this.point(normal, 0, 0.24, 0.24), b = this.point(normal, 0, 0.45, 0.24);
		const c = this.point(normal, 0, 0.45, 0.45), d = this.point(normal, 0, 0.24, 0.45);
		const handle: Handle = { id: operation + "plane" + normal, operation, axis, plane, lines: [], faces: [] };
		quad(handle, a, b, c, d);
		this.handles.push(handle);
	}

	draw(gizmos: Gizmos, highlight?: string) {
		gizmos.matrix = Matrix.identity();
		gizmos.depthTest = false;
		for (const handle of this.handles) {
			const colorAxis = handle.plane === undefined ? handle.axis : (handle.axis + 2) % 3;
			gizmos.color = handle.id === highlight ? new Color(1, 0.87, 0.35) :
				new Color(...colors[colorAxis], handle.plane === undefined ? 1 : 0.58);
			for (const line of handle.lines) gizmos.drawLine(...line);
			for (const face of handle.faces) gizmos.drawTriangle(...face);
		}
	}

	pick(pointer: Point) {
		let hit: { handle: Handle; distance: number; tangent?: Point } | undefined;
		for (const handle of this.handles) {
			for (const [from, to] of handle.lines) {
				const a = this.camera.project(from), b = this.camera.project(to);
				if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) < 0.2) continue;
				const edge = edgeDistance(pointer, a, b);
				if (edge.distance < (hit?.distance ?? 6)) hit = { handle, ...edge };
			}
			for (const [pa, pb, pc] of handle.faces) {
				const a = this.camera.project(pa), b = this.camera.project(pb), c = this.camera.project(pc);
				if (a && b && c && inside(pointer, a, b, c) && (!hit || hit.distance > 1))
					hit = { handle, distance: 1 };
			}
		}
		return hit;
	}

	begin(pointer: Point, hit: NonNullable<ReturnType<TransformGizmo["pick"]>>): TransformDrag | undefined {
		const { operation, axis, plane } = hit.handle;
		const direction = this.directions[axis];
		const second = plane === undefined ? undefined : this.directions[plane];
		const original = this.node.local();
		const world = this.node.worldMatrix();
		const parent = this.node.parent()?.worldMatrix() ?? Matrix.identity();
		const [x, y, z] = basis(parent);
		if (Math.abs(dot(x, cross(y, z))) < 1e-9) return;
		const inverse = parent.inverse();
		const pivot = this.pivot;

		if (operation === "rotate") {
			const start = Math.abs(dot(direction, this.camera.forward)) > 0.18 ?
				this.camera.planePoint(pointer, pivot, direction) : undefined;
			const rotation = [Matrix.rotateX, Matrix.rotateY, Matrix.rotateZ][axis];
			return { original, update: next => {
				const current = start && this.camera.planePoint(next, pivot, direction);
				const a = start && sub(start, pivot), b = current && sub(current, pivot);
				const tangent = hit.tangent;
				const angle = a && b ? Math.atan2(dot(direction, cross(a, b)), dot(a, b)) :
					tangent ? ((next.x - pointer.x) * tangent.x + (next.y - pointer.y) * tangent.y) / radius : 0;
				if (Math.abs(angle) < 1e-6) return original;
				return inverse.mul(Matrix.translate(pivot)).mul(rotation(angle))
					.mul(Matrix.translate(mul(pivot, -1))).mul(world);
			} };
		}

		const normal = normalized(second ? cross(direction, second) :
			sub(this.camera.forward, mul(direction, dot(this.camera.forward, direction))));
		const start = this.camera.planePoint(pointer, pivot, normal);
		if (!start) return;
		return { original, update: next => {
			const current = this.camera.planePoint(next, pivot, normal);
			if (!current) return;
			const delta = sub(current, start);
			const along = dot(delta, direction);
			if (operation === "move") {
				const offset = second ? add(mul(direction, along), mul(second, dot(delta, second))) : mul(direction, along);
				return dot(offset, offset) > 1e-12 ? inverse.mul(Matrix.translate(offset)).mul(world) : original;
			}

			// Slide in the selected local basis, including nodes under non-uniformly scaled parents.
			const factors = [1, 1, 1];
			const relative = second && sub(delta, mul(direction, along));
			const across = second && relative ? dot(relative, second) / (1 - dot(direction, second) ** 2) : 0;
			const a = along - (second ? across * dot(direction, second) : 0);
			if (Math.hypot(a, across) < 1e-6) return original;
			factors[axis] = Math.max(0.001, 1 + a / this.size);
			if (plane !== undefined) factors[plane] = Math.max(0.001, 1 + across / this.size);
			return original.mul(Matrix.scale(vec(...factors)));
		} };
	}
}
