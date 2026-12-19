// A segment stores its mode, normalized handle times and offsets from the two endpoint values.
export enum Interpolation { Linear, Smooth, Step }
export type Segment = [Interpolation, number, number, number, number];
type Point = number[];

function slope(keys: Point[], i: number) {
	if (i <= 0 || i >= keys.length - 1) return 0;
	const a = keys[i - 1], b = keys[i], c = keys[i + 1];
	const left = (b[1] - a[1]) / (b[0] - a[0]);
	const right = (c[1] - b[1]) / (c[0] - b[0]);
	return left * right > 0 ? 2 * left * right / (left + right) : 0;
}

export function segment(keys: Point[], i: number, mode: Interpolation): Segment {
	const dt = (keys[i + 1][0] - keys[i][0]) / 3;
	return [mode, 1 / 3, dt * slope(keys, i), 2 / 3, -dt * slope(keys, i + 1)];
}

export function handles(keys: Point[], i: number, s: Segment) {
	const a = keys[i], b = keys[i + 1], dt = b[0] - a[0];
	return [[a[0] + dt * s[1], a[1] + s[2]], [a[0] + dt * s[3], b[1] + s[4]]];
}

function cubic(a: Point, b: Point, c: Point, d: Point, t: number) {
	const u = 1 - t;
	return [0, 1].map(i => u*u*u*a[i] + 3*u*t*(u*b[i] + t*c[i]) + t*t*t*d[i]);
}

export function curvePoints(keys: Point[], segments: Segment[]) {
	if (!keys.length) return [];
	const points = [[0, keys[0][1]], keys[0]];
	for (const [i, s] of segments.entries()) {
		const a = keys[i], b = keys[i + 1];
		if (s[0] === Interpolation.Step) points.push([b[0], a[1]]);
		if (s[0] === Interpolation.Smooth) {
			const [left, right] = handles(keys, i, s);
			const count = Math.ceil(16 + (b[0] - a[0]) * 48);
			for (let j = 1; j < count; ++j) points.push(cubic(a, left, right, b, j / count));
		}
		points.push(b);
	}
	points.push([1, keys[keys.length - 1][1]]);
	return points;
}

// Preserve unaffected segments when inserting or removing a key.
export function resizeSegments(old: Point[], next: Point[], segments: Segment[]) {
	return next.slice(1).map((b, i) => {
		const a = next[i];
		const j = old.findIndex(k => k[0] === a[0]);
		if (j >= 0 && old[j + 1]?.[0] === b[0]) return segments[j];
		const parent = old.findIndex(k => k[0] > a[0]) - 1;
		return segment(next, i, segments[parent]?.[0] ?? Interpolation.Linear);
	});
}
