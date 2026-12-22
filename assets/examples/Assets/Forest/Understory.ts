// Keep the same tufts and boulders when a tile comes back into range.
function randomStream(x: number, z: number) {
	let seed = Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ 0x9747b28c;
	return () => {
		seed ^= seed << 13;
		seed ^= seed >>> 17;
		seed ^= seed << 5;
		return (seed >>> 0) / 4294967296;
	};
}

interface Obstacle {
	x: number;
	z: number;
	radius: number;
}

interface Tile {
	root: Node;
	rocks: Obstacle[];
}

function prototype(source: LODGroup) {
	const { mesh, lowerMeshes, materials, screenHeights, fadeWidths, fadeMode, animateCrossFade } = source;
	return (parent: Node, x: number, y: number, z: number, angle: number, scale: number) => {
		const node = new Node();
		node.setEditorVisible(false);
		node.position = new Vector3(x, y, z);
		node.euler = new Vector3(0, angle, 0);
		node.scale = new Vector3(scale, scale, scale);
		const group = node.createComponent(LODGroup)!;
		group.mesh = mesh;
		group.lowerMeshes = lowerMeshes;
		group.materials = materials;
		group.screenHeights = screenHeights;
		group.fadeWidths = fadeWidths;
		group.fadeMode = fadeMode;
		group.animateCrossFade = animateCrossFade;
		parent.addChild(node);
	};
}

export class Understory {
	private readonly tiles = new Map<string, Tile>();
	private readonly grass;
	private readonly stone;
	private readonly boulder;
	private readonly fixed: Obstacle[];
	private lastX = NaN;
	private lastZ = NaN;

	constructor(private readonly root: Node, private readonly terrain: Terrain,
		fescue: LODGroup, cobble: LODGroup, crag: LODGroup, bankRocks: Node | null) {
		this.grass = prototype(fescue);
		this.stone = prototype(cobble);
		this.boulder = prototype(crag);
		this.fixed = [cobble, crag].map((group, i) => {
			const { x, z } = group.getNode()!.position;
			return { x, z, radius: i ? 1.15 : 0.88 };
		});
		if (bankRocks) {
			for (let i = 0; i < bankRocks.childCount(); i++) {
				const rock = bankRocks.child(i)!;
				const world = rock.worldMatrix();
				const radius = Math.max(rock.scale.x, rock.scale.z);
				if (radius > 0.5) this.fixed.push({ x: world._41, z: world._43, radius });
			}
		}
	}

	update(position: Vector3) {
		const cx = Math.floor(position.x / 8), cz = Math.floor(position.z / 8);
		if (cx === this.lastX && cz === this.lastZ) return;
		this.lastX = cx;
		this.lastZ = cz;
		const active = new Set<string>();
		for (const grass of [true, false]) {
			const size = grass ? 8 : 24;
			const radius = grass ? 3 : 5;
			for (let j = -radius; j <= radius; j++)
				for (let i = -radius; i <= radius; i++) {
					const x = Math.floor(position.x / size) + i, z = Math.floor(position.z / size) + j;
					const key = `${size}/${x}/${z}`;
					active.add(key);
					if (!this.tiles.has(key)) this.tiles.set(key, this.populate(x, z, size, grass));
				}
		}
		for (const [key, tile] of this.tiles) {
			if (active.has(key)) continue;
			tile.root.removeFromParent();
			this.tiles.delete(key);
		}
	}

	private populate(tx: number, tz: number, size: number, grass: boolean): Tile {
		const root = new Node();
		root.setEditorVisible(false);
		const rocks: Obstacle[] = [];
		const random = randomStream(tx, tz + size);
		const count = grass ? 108 : 8;
		for (let i = 0; i < count; i++) {
			const x = (tx + random()) * size, z = (tz + random()) * size;
			const sample = this.terrain.sampleSurface(x, z);
			if (!sample.length) continue;
			const [y, moss, meadow, soil, scree] = sample;
			const angle = random() * Math.PI * 2;
			if (grass) {
				const density = 0.56 + 0.22 * Math.sin(x * 0.77 + z * 0.48) + 0.2 * Math.sin(z * 1.3 - x * 0.27);
				if (random() > density * (moss + meadow) ** 2 || scree > 0.32) continue;
				this.grass(root, x, y, z, angle, 0.43 + random() * (0.43 + meadow * 0.45));
			} else {
				// Do not plant upright boulders halfway down a cliff face.
				if (scree > 0.7 && Math.abs(this.terrain.sampleSurface(x + 1, z)[0] - y) > 1) continue;
				if (random() > 0.14 + 0.78 * scree || soil > 0.54 || Math.hypot(x - 4, z + 14) < 4) continue;
				const tall = random() > 0.48 + scree * 0.26;
				const scale = 0.21 + random() ** 2 * (tall ? 1.74 : 1.05);
				if (this.fixed.some(rock => Math.hypot(rock.x - x, rock.z - z) < rock.radius + scale)) continue;
				const place = tall ? this.boulder : this.stone;
				place(root, x, y - scale * 0.09, z, angle, scale);
				if (scale > 0.51) rocks.push({ x, z, radius: scale * (tall ? 1.15 : 0.88) });
			}
		}
		if (root.childCount()) this.root.addChild(root);
		return { root, rocks };
	}

	avoidRocks(position: Vector3) {
		const push = ({ x, z, radius }: Obstacle) => {
			const dx = position.x - x, dz = position.z - z;
			const distance = Math.hypot(dx, dz);
			if (distance >= radius + 0.32 || !distance) return;
			position.x = x + dx / distance * (radius + 0.32);
			position.z = z + dz / distance * (radius + 0.32);
		};
		this.fixed.forEach(push);
		const x = Math.floor(position.x / 24), z = Math.floor(position.z / 24);
		for (let j = z - 1; j <= z + 1; j++)
			for (let i = x - 1; i <= x + 1; i++) this.tiles.get(`24/${i}/${j}`)?.rocks.forEach(push);
	}

	clear() {
		for (const tile of this.tiles.values()) tile.root.removeFromParent();
		this.tiles.clear();
	}
}
