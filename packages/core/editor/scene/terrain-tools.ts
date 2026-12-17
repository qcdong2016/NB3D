interface TerrainTools {
	brush: { mode(): string; radius(): number };
	find(node: Node): Component | undefined;
	editable(terrain: Component): boolean;
	focus(node: Node, terrain: Component): { center: Vector3; distance: number } | undefined;
	hit(terrain: Component, origin: Vector3, direction: Vector3): Vector3 | undefined;
	apply(terrain: Component, x: number, z: number, shift: boolean): boolean;
	load(terrain: Component): boolean;
	reset(): void;
}

export let terrainTools: TerrainTools = {
	brush: { mode: () => "view", radius: () => 1 },
	find: () => undefined,
	editable: () => false,
	focus: () => undefined,
	hit: () => undefined,
	apply: () => false,
	load: () => false,
	reset: () => {},
};

export function registerTerrainTools(tools: TerrainTools) {
	terrainTools = tools;
}
