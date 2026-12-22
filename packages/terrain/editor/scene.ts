import { isAssetReference } from "../../editor_app/editor/assets/reference";
import { t } from "../../editor_app/editor/i18n";
import { registerSceneComponent } from "../../editor_app/editor/scene/component-extensions";
import { expect, list } from "../../editor_app/editor/scene/document-values";
import { registerTerrainTools, terrainTools } from "../../editor_app/editor/scene/terrain-tools";
import { onDrawGizmosSelected } from "../../editor_app/editor/scene/gizmos";
import { editor } from "../../editor_app/editor/scene/editor-scene";
import type { SceneReferences } from "../../editor_app/editor/scene/scene-references";
import { applyTerrainBrush, loadDefaultTerrain, resetTerrainTools, terrainBrush } from "./terrain";
import { activateNeighbor, drawNeighbors, hitNeighbor } from "./neighbors";
import { terrainLoader } from "./runtime";
import { text } from "./text";

const connections = new WeakMap<SceneReferences, [Terrain, Terrain][]>();

registerSceneComponent("TerrainCollider", { single: true });

registerSceneComponent("Terrain", {
	single: true,
	added(node, component) {
		if (editor.initializeTerrain(node, component as Terrain)) {
			for (let i = 0; i < node.componentCount(); ++i)
				if (node.component(i) instanceof TerrainCollider) return;
			node.createComponent(TerrainCollider);
		}
	},
	save(node, index, component, { resources, reference }) {
		const terrain = component as Terrain;
		const data = resources.asset(node, index, "data");
		if (!isAssetReference(data)) return;
		const neighbors = Array.from({ length: terrain.neighborCount() }, (_, i) => reference(terrain.neighborNode(i)))
			.filter(id => id !== null);
		return { data, neighbors: neighbors.length ? neighbors : undefined };
	},
	restore({ resources, findNode, defer }) {
		const terrains = new Map<number, Terrain>();
		const links: [Terrain, Terrain][] = [];
		connections.set(resources, links);
		return (node, index, component, state) => {
			expect(!terrains.has(node.id()), t(text.oneTerrainPerNode));
			const terrain = component as Terrain;
			terrains.set(node.id(), terrain);
			if (!state) return;
			expect(isAssetReference(state.data), t(text.invalidTerrainConfiguration));
			resources.setAsset(node, index, "data", state.data);
			defer(() => {
				for (const id of list(state.neighbors ?? [])) {
					const other = terrains.get(findNode(id).id());
					expect(other && other !== terrain, t(text.invalidTerrainConnection));
					if (node.id() < other.getNode()!.id()) links.push([terrain, other]);
				}
			});
		};
	},
	apply({ assets, resources, issues, defer }) {
		const loader = terrainLoader(resources, assets, issues);
		const links = connections.get(resources) ?? [];
		connections.delete(resources);
		defer(() => {
			for (const [a, b] of links)
				if (!loader.connect(a, b)) issues.push({ node: a.getNode()!, message: t(text.invalidTerrainConnection) });
			loader.finish();
		});
		return (node, index) => {
			const terrain = node.component(index) as Terrain;
			while (terrain.neighborCount()) {
				const neighbor = terrain.neighborNode(0);
				const other = neighbor && terrainTools.find(neighbor) as Terrain | undefined;
				if (!other) break;
				links.push([terrain, other]);
				terrain.disconnect(other);
			}
			loader.load(node, index, terrain);
		};
	},
});

onDrawGizmosSelected("Terrain", (gizmos, component) => {
	const terrain = component as Terrain;
	const width = terrain.cellsX(), depth = terrain.cellsZ(), spacing = terrain.spacing();
	if (!width || !depth) return;
	const point = (x: number, z: number) => new Vector3(x * spacing, terrain.height(x, z), z * spacing);
	const edge = (x: number, z: number, dx: number, dz: number, length: number) => {
		let previous = point(x, z);
		const step = Math.ceil(length / 128);
		for (let i = 0; i < length; i += step) {
			const distance = Math.min(length, i + step);
			const next = point(x + dx * distance, z + dz * distance);
			gizmos.drawLine(previous, next);
			previous = next;
		}
	};
	edge(0, 0, 1, 0, width);
	edge(0, depth, 1, 0, width);
	edge(0, 0, 0, 1, depth);
	edge(width, 0, 0, 1, depth);
});

registerTerrainTools({
	brush: terrainBrush,
	placement: {
		active: () => terrainBrush.mode() === "neighbors",
		hint: () => t(text.neighborHint),
		draw: drawNeighbors,
		hit: hitNeighbor,
		activate: activateNeighbor,
	},
	apply: (component, x, z, shift) => applyTerrainBrush(component as Terrain, x, z, shift),
	load: component => loadDefaultTerrain(component as Terrain),
	reset: resetTerrainTools,
	find(node) {
		for (let i = 0; i < node.componentCount(); i++)
			if (node.componentType(i) === "Terrain") return node.component(i);
	},
	editable: component => (component as Terrain).brushEditable(),
	focus(node, component) {
		const terrain = component as Terrain;
		const x = Math.floor(terrain.cellsX() * 0.5), z = Math.floor(terrain.cellsZ() * 0.5);
		const spacing = terrain.spacing();
		if (terrainBrush.mode() === "neighbors") return {
			center: node.worldMatrix().transformPoint(new Vector3(x * spacing, 0, z * spacing)),
			distance: 3.6 * Math.max(x, z) * spacing,
		};
		return {
			center: node.worldMatrix().transformPoint(new Vector3(x * spacing, terrain.height(x, z), z * spacing)),
			distance: Math.max(8, Math.hypot(x, z) * spacing * 1.65),
		};
	},
	hit(component, origin, direction) {
		const hit = (component as Terrain).raycast(origin, direction);
		return hit.length === 3 ? new Vector3(hit[0], hit[1], hit[2]) : undefined;
	},
});
