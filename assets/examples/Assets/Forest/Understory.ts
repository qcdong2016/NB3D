// Keep the same tufts when a tile comes back into range.
function randomStream(x: number, z: number) {
	let seed = Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ 0x9747b28c;
	return () => {
		seed ^= seed << 13;
		seed ^= seed >>> 17;
		seed ^= seed << 5;
		return (seed >>> 0) / 4294967296;
	};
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
	private readonly tiles = new Map<string, Node>();
	private readonly grass;
	private lastX = NaN;
	private lastZ = NaN;

	constructor(private readonly root: Node, private readonly terrain: Terrain, fescue: LODGroup) {
		this.grass = prototype(fescue);
	}

	update(position: Vector3) {
		const cx = Math.floor(position.x / 8), cz = Math.floor(position.z / 8);
		if (cx === this.lastX && cz === this.lastZ) return;
		this.lastX = cx;
		this.lastZ = cz;
		const active = new Set<string>();
		for (let z = cz - 3; z <= cz + 3; z++) {
			for (let x = cx - 3; x <= cx + 3; x++) {
				const key = `${x}/${z}`;
				active.add(key);
				if (!this.tiles.has(key)) this.tiles.set(key, this.populate(x, z));
			}
		}
		for (const [key, tile] of this.tiles) {
			if (active.has(key)) continue;
			tile.removeFromParent();
			this.tiles.delete(key);
		}
	}

	private populate(tx: number, tz: number) {
		const root = new Node();
		root.setEditorVisible(false);
		const random = randomStream(tx, tz + 8);
		for (let i = 0; i < 108; i++) {
			const x = (tx + random()) * 8, z = (tz + random()) * 8;
			const sample = this.terrain.sampleSurface(x, z);
			if (!sample.length) continue;
			const [y, moss, meadow, , scree] = sample;
			const angle = random() * Math.PI * 2;
			const density = 0.56 + 0.22 * Math.sin(x * 0.77 + z * 0.48) + 0.2 * Math.sin(z * 1.3 - x * 0.27);
			if (random() > density * (moss + meadow) ** 2 || scree > 0.32) continue;
			this.grass(root, x, y, z, angle, 0.43 + random() * (0.43 + meadow * 0.45));
		}
		if (root.childCount()) this.root.addChild(root);
		return root;
	}

	clear() {
		for (const tile of this.tiles.values()) tile.removeFromParent();
		this.tiles.clear();
	}
}
