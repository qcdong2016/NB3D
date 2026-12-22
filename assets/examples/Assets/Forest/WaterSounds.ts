import { NB3DComponent, NB3DProperty, type GameScript, type ScriptContext } from "nb3d:script";

// Main channel X at each terrain row, from Z = -1024 in 8 m steps.
const channel = [
	-8.04, -4.94, -1.35, 2.56, 6.59, 10.58, 14.37, 17.82, 20.82, 23.3, 25.24, 26.63, 27.52, 27.98, 28.12, 28.06,
	27.94, 27.91, 28.12, 28.7, 29.76, 31.39, 33.65, 36.57, 40.13, 44.26, 48.89, 53.87, 59.06, 64.29, 69.35, 74.06,
	78.23, 81.67, 84.23, 85.78, 86.23, 85.52, 83.65, 80.63, 76.55, 71.52, 65.67, 59.18, 52.23, 45.03, 37.77, 30.64,
	23.81, 17.45, 11.65, 6.52, 2.09, -1.63, -4.68, -7.1, -9.02, -10.53, -11.79, -12.94, -14.12, -15.48, -17.12, -19.15,
	-21.64, -24.61, -28.05, -31.92, -36.15, -40.61, -45.17, -49.67, -53.92, -57.74, -60.96, -63.41, -64.95, -65.45, -64.84, -63.07,
	-60.15, -56.1, -51.02, -45.03, -38.27, -30.92, -23.19, -15.28, -7.39, 0.27, 7.53, 14.22, 20.22, 25.44, 29.83, 33.38,
	36.12, 38.12, 39.47, 40.3, 40.75, 40.98, 41.12, 41.34, 41.77, 42.51, 43.63, 45.2, 47.2, 49.63, 52.41, 55.45,
	58.61, 61.76, 64.73, 67.35, 69.46, 70.9, 71.54, 71.28, 70.04, 67.78, 64.52, 60.29, 55.19, 47.0, 38.0, 28.75,
	21.0, 16.5, 14.0, 11.5, 5.6, -2.29, -6.52, -9.78, -12.04, -13.28, -13.54, -12.9, -11.46, -9.35, -6.73, -3.76,
	-0.61, 2.55, 5.59, 8.37, 10.8, 12.8, 14.37, 15.49, 16.23, 16.66, 16.88, 17.02, 17.25, 17.7, 18.53, 19.88,
	21.88, 24.62, 28.17, 32.56, 37.78, 43.78, 50.47, 57.73, 65.39, 73.28, 81.19, 88.92, 96.27, 103.03, 109.02, 114.1,
	118.15, 121.07, 122.84, 123.45, 122.95, 121.41, 118.96, 115.74, 111.92, 107.67, 103.17, 98.61, 94.15, 89.92, 86.05, 82.61,
	79.64, 77.15, 75.12, 73.48, 72.12, 70.94, 69.79, 68.53, 67.02, 65.1, 62.67, 59.63, 55.91, 51.48, 46.35, 40.55,
	34.19, 27.36, 20.23, 12.97, 5.77, -1.18, -7.67, -13.52, -18.55, -22.63, -25.65, -27.52, -28.23, -27.78, -26.23, -23.67,
	-20.23, -16.06, -11.35, -6.29, -1.06, 4.13, 9.11, 13.74, 17.87, 21.43, 24.35, 26.61, 28.24, 29.3, 29.88, 30.09,
	30.06, 29.94, 29.88, 30.02, 30.48, 31.37, 32.76, 34.7, 37.18, 40.18, 43.63, 47.42, 51.41, 55.44, 59.35, 62.94,
	66.04,
];

type Point = readonly [number, number, number];

// Centre lines follow the water surface, including both sides of the island.
// Keep upper and lower reaches separate across the waterfall.
const waterways: Point[][] = [
	channel.map((x, i) => {
		const z = i * 8 - 1024;
		return [x, -0.48 - 0.009 * z, z] as const;
	}),
	// Western creek
	[
		[-336.0, 26.668, -48.0], [-329.22, 25.599, -44.77], [-319.49, 24.1, -39.9], [-308.35, 22.437, -34.66],
		[-297.34, 20.854, -30.27], [-288.0, 19.566, -28.0], [-280.7, 18.61, -28.83], [-274.43, 17.828, -31.94],
		[-268.61, 17.128, -35.82], [-262.66, 16.42, -39.01], [-256.0, 15.623, -40.0], [-248.38, 14.711, -38.46],
		[-240.19, 13.746, -35.39], [-231.81, 12.781, -31.29], [-223.62, 11.862, -26.66], [-216.0, 11.03, -22.0],
		[-209.22, 10.3, -16.58], [-203.01, 9.636, -10.07], [-196.99, 9.006, -3.57], [-190.78, 8.384, 1.82],
		[-184.0, 7.75, 5.0], [-176.38, 7.093, 5.0], [-168.19, 6.437, 2.56], [-159.81, 5.806, -0.88],
		[-151.62, 5.215, -3.88], [-144.0, 4.677, -5.0], [-137.15, 4.193, -3.63], [-130.82, 3.75, -0.74],
		[-124.7, 3.332, 2.78], [-118.53, 2.93, 5.99], [-112.0, 2.536, 8.0], [-104.93, 2.146, 8.45],
		[-97.5, 1.768, 7.94], [-90.02, 1.416, 7.02], [-82.75, 1.097, 6.19], [-76.0, 0.816, 6.0],
		[-69.74, 0.569, 6.31], [-63.79, 0.349, 6.78], [-58.17, 0.091, 7.58], [-52.9, -0.174, 8.93],
		[-48.0, -0.383, 11.0], [-43.74, -0.523, 14.2], [-40.09, -0.616, 18.4], [-36.67, -0.681, 23.0],
		[-33.1, -0.727, 27.4], [-29.0, -0.759, 31.0], [-23.83, -0.784, 33.8], [-17.86, -0.806, 36.2],
		[-11.86, -0.824, 38.2], [-6.65, -0.838, 39.8], [-3, -0.849, 41],
	],
	// Northern branch
	[
		[-224.0, 12.67, -112.0], [-221.71, 12.407, -109.47], [-218.74, 12.066, -105.86], [-214.9, 11.636, -101.7],
		[-210.05, 11.112, -97.57], [-204.0, 10.486, -94.0], [-195.91, 9.695, -91.34], [-185.9, 8.766, -89.21],
		[-175.22, 7.824, -87.11], [-165.17, 6.979, -84.54], [-157.0, 6.311, -81.0], [-150.82, 5.807, -76.24],
		[-145.77, 5.392, -70.6], [-141.71, 5.052, -64.44], [-138.5, 4.775, -58.12], [-136.0, 4.552, -52.0],
		[-134.87, 4.423, -46.06], [-135.22, 4.392, -40.07], [-136.02, 4.391, -34.05], [-136.29, 4.355, -28.02],
		[-135.0, 4.215, -22.0], [-131.44, 3.923, -15.52], [-126.28, 3.532, -8.56], [-120.6, 3.124, -1.84],
		[-115.48, 2.771, 3.92], [-112, 2.536, 8],
	],
	// Island channel
	[
		[-112.0, 2.536, 8.0], [-109.78, 2.378, 11.83], [-106.71, 2.161, 17.34], [-103.05, 1.91, 23.62],
		[-99.06, 1.649, 29.81], [-95.0, 1.401, 35.0], [-90.83, 1.163, 39.31], [-86.38, 0.923, 43.34],
		[-81.7, 0.685, 46.9], [-76.89, 0.457, 49.85], [-72.0, 0.244, 52.0], [-66.96, 0.044, 53.2],
		[-61.72, -0.155, 53.56], [-56.4, -0.408, 53.32], [-51.12, -0.644, 52.72], [-46.0, -0.811, 52.0],
		[-40.99, -0.899, 51.0], [-36.02, -0.922, 49.56], [-31.14, -0.911, 47.92], [-26.45, -0.897, 46.32],
		[-22.0, -0.885, 45.0], [-17.58, -0.875, 43.94], [-13.13, -0.867, 42.99], [-8.99, -0.86, 42.17],
		[-5.5, -0.853, 41.5], [-3, -0.849, 41],
	],
	// Plunge pool
	[
		[32, -0.624, 16], [24, -0.624, 16], [14, -0.624, 16],
	],
	// Upper river
	[
		[304.0, 59.131, -8.0], [298.35, 57.453, -6.9], [290.26, 55.1, -5.49], [280.98, 52.473, -3.63],
		[271.81, 49.953, -1.18], [264.0, 47.867, 2.0], [258.04, 46.312, 6.4], [253.08, 45.042, 11.92],
		[248.4, 43.865, 17.84], [243.28, 42.599, 23.44], [237.0, 41.078, 28.0], [229.1, 39.216, 31.79],
		[220.05, 37.151, 35.3], [210.55, 35.063, 38.1], [201.3, 33.109, 39.81], [193.0, 31.42, 40.0],
		[185.82, 30.009, 37.83], [179.29, 28.767, 33.58], [173.15, 27.633, 28.5], [167.14, 26.557, 23.89],
		[161.0, 25.49, 21.0], [154.82, 24.451, 19.94], [148.77, 23.468, 19.85], [142.71, 22.515, 20.59],
		[136.5, 21.574, 22.02], [130.0, 20.625, 24.0], [123.01, 19.647, 27.32], [115.62, 18.662, 32.08],
		[108.14, 17.714, 37.08], [100.83, 16.837, 41.12], [94.0, 16.06, 43.0], [87.53, 15.363, 42.11],
		[81.22, 14.72, 39.26], [75.26, 14.146, 35.34], [69.79, 13.646, 31.29], [65.0, 13.231, 28.0],
		[61.02, 12.902, 25.38], [57.75, 12.642, 22.83], [54.97, 12.429, 20.49], [52.46, 12.242, 18.5],
		[50.0, 12.065, 17.0], [47.52, 11.892, 16.14], [45.16, 11.732, 15.83], [43.04, 11.593, 15.85],
		[41.28, 11.48, 15.98], [40, 11.4, 16],
	],
	// Upper tributary
	[
		[248.0, 43.765, 91.0], [243.75, 42.714, 89.19], [237.74, 41.255, 86.54], [230.74, 39.598, 83.58],
		[223.57, 37.945, 80.89], [217.0, 36.472, 79.0], [210.86, 35.13, 78.5], [204.63, 33.803, 79.01],
		[198.57, 32.546, 79.67], [192.94, 31.408, 79.62], [188.0, 30.433, 78.0], [183.89, 29.638, 74.48],
		[180.42, 28.979, 69.64], [177.42, 28.418, 63.96], [174.67, 27.911, 57.92], [172.0, 27.425, 52.0],
		[169.3, 26.94, 45.62], [166.71, 26.481, 38.47], [164.37, 26.071, 31.41], [162.42, 25.734, 25.3],
		[161, 25.49, 21],
	],
];

function nearestWater(ear: Vector3, radius: number): Vector3 | undefined {
	const { x: ex, y: ey, z: ez } = ear;
	let best = radius * radius;
	let x = 0, y = 0, z = 0;
	for (const reach of waterways) {
		for (let i = 1; i < reach.length; i++) {
			const [ax, ay, az] = reach[i - 1], [bx, by, bz] = reach[i];
			if (ez < Math.min(az, bz) - radius || ez > Math.max(az, bz) + radius ||
				ex < Math.min(ax, bx) - radius || ex > Math.max(ax, bx) + radius) continue;
			const dx = bx - ax, dy = by - ay, dz = bz - az;
			const dot = (ex - ax) * dx + (ey - ay) * dy + (ez - az) * dz;
			const t = Math.max(0, Math.min(1, dot / (dx * dx + dy * dy + dz * dz)));
			const u = ax + t * dx, v = ay + t * dy, w = az + t * dz;
			const distance = (ex - u) ** 2 + (ey - v) ** 2 + (ez - w) ** 2;
			if (distance < best) {
				best = distance;
				x = u;
				y = v;
				z = w;
			}
		}
	}
	return best < radius * radius ? new Vector3(x, y, z) : undefined;
}

// Camera distance already controls spatial gain. Fade the last few metres
// on the player side too, so a trailing camera cannot keep distant water audible.
class WaterLoop {
	private readonly volume: number;
	private gain = 1;
	private active = false;

	constructor(private readonly source: AudioSource) {
		this.volume = source.volume;
	}

	update(ear: Vector3, player: Vector3, point: Vector3 | undefined, mix = 1) {
		const radius = this.source.maxDistance;
		const distance = (p: Vector3, q: Vector3) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
		const remaining = point ? radius - Math.max(distance(ear, point), distance(player, point)) : 0;
		if (remaining <= 0) {
			if (this.active) this.source.stop();
			this.active = false;
			return;
		}
		if (!this.active && remaining < 0.5) return;
		const gain = Math.min(1, remaining / 6);
		const level = gain * gain * (3 - 2 * gain) * mix;
		if (level !== this.gain) {
			this.gain = level;
			this.source.volume = this.volume * level;
		}
		if (!this.active) this.active = this.source.play();
	}
}

@NB3DComponent({ label: "溪流与瀑布声" })
export class WaterSounds implements GameScript {
	@NB3DProperty(AudioSource, { label: "溪流" })
	brook: AudioSource | null = null;

	@NB3DProperty(AudioSource, { label: "瀑布" })
	falls: AudioSource | null = null;

	@NB3DProperty(Node, { label: "角色" })
	player: Node | null = null;

	private streamLoop?: WaterLoop;
	private fallsLoop?: WaterLoop;

	onStart() {
		if (this.brook) this.streamLoop = new WaterLoop(this.brook);
		if (this.falls) this.fallsLoop = new WaterLoop(this.falls);
	}

	onUpdate(_dt: number, { camera }: ScriptContext) {
		const ear = camera.getNode()?.position;
		if (!ear) return;
		const player = this.player?.position ?? ear;
		const falls = this.falls?.getNode()?.position;
		if (falls) this.fallsLoop?.update(ear, player, falls);

		const emitter = this.brook?.getNode();
		if (!emitter || !this.brook) return;
		const point = nearestWater(ear, this.brook.maxDistance);
		if (point) emitter.position = point;
		// The brook and the plunge pool share a reach. Keep the small
		// bubbling stream out of the roar near the base of the falls.
		let mix = 1;
		if (falls && this.falls?.isPlaying() && this.falls.volume > 0) {
			const distance = Math.min(
				Math.hypot(ear.x - falls.x, ear.y - falls.y, ear.z - falls.z),
				Math.hypot(player.x - falls.x, player.y - falls.y, player.z - falls.z),
			);
			const radius = Math.max(0.01, Math.min(16, this.falls.maxDistance));
			const t = Math.max(0, Math.min(1, (distance / radius - 0.625) / 0.375));
			mix = t * t * (3 - 2 * t);
		}
		this.streamLoop?.update(ear, player, point, mix);
	}
}
