import { isAssetReference } from "../../core/editor/assets/reference";
import { t } from "../../core/editor/i18n";
import { text } from "./text";
import { registerSceneComponent } from "../../core/editor/scene/component-extensions";
import { color, expect, integer, list, number, record } from "../../core/editor/scene/document-values";
import { registerTerrainTools } from "../../core/editor/scene/terrain-tools";
import { applyTerrainBrush, loadDefaultTerrain, resetTerrainTools, terrainBrush } from "./terrain";
import { editor } from "../../core/editor/scene/editor-scene";

const colorValues = (color: Color) => [color.r, color.g, color.b, color.a];
const differentColor = (value: Color, baseline: Color) =>
	colorValues(value).some((channel, index) => channel !== colorValues(baseline)[index]) ? colorValues(value) : undefined;

registerSceneComponent("Terrain", {
	single: true,
	added: (node, component) => { editor.initializeTerrain(node, component as Terrain); },
	save(node, index, component, { assets, resources, reference }) {
		const tile = component as Terrain;
		const grass = tile.grass();
		if (!tile.patchSize()) return;
		const heights = tile.heights(), weights = tile.weights(), densities = tile.grassDensities();
		const neighbors = Array.from({ length: tile.neighborCount() }, (_, i) => reference(tile.neighborNode(i)))
			.filter(id => id !== null);
		const defaultLayer = new TerrainLayer();
		const defaultGrass = new TerrainGrass();
		const grassParameters = grass?.parameters();
		const layerNames = ["density", "minHeight", "maxHeight", "drawDistance", "seed", "layer"];
		const layerDefaults = defaultGrass.parameters();
		const lod = tile.lodLevels() !== Math.log2(tile.patchSize()) + 1 ||
			tile.lodDistance() !== Math.fround(tile.spacing() * tile.patchSize() * 2);
		const layers = Array.from({ length: 4 }, (_, i) => {
			const layer = tile.layer(i);
			if (!layer) return null;
			const path = layer.texture();
			const saved = resources.asset(node, index, "terrainTexture." + i);
			const texture = isAssetReference(saved) ? saved : path ? assets.textureReference(path) : undefined;
			expect(texture || !path, t(text.unindexedTerrainTexture) + " " + path);
			return {
				tint: differentColor(layer.tint(), defaultLayer.tint()),
				texture,
				repeat: layer.repeat() !== defaultLayer.repeat() ? layer.repeat() : undefined,
			};
		});
		while (layers.at(-1) === null) layers.pop();
		return {
			cells: [tile.cellsX(), tile.cellsZ()],
			spacing: tile.spacing() !== 1 ? tile.spacing() : undefined,
			patchSize: tile.patchSize() !== 32 ? tile.patchSize() : undefined,
			lod: lod ? { levels: tile.lodLevels(), distance: tile.lodDistance() } : undefined,
			heights: heights.some(Boolean) ? heights : undefined,
			weights: weights.some((weight, index) => weight !== (index % 4 ? 0 : 1)) ? weights : undefined,
			grassDensities: densities.some(Boolean) ? densities : undefined,
			layers: layers.length ? layers : undefined,
			grass: grass && grassParameters ? {
				tint: differentColor(grass.tint(), defaultGrass.tint()),
				...Object.fromEntries(layerNames.flatMap((name, i) =>
					grassParameters[i] === layerDefaults[i] ? [] : [[name, grassParameters[i]]])),
			} : undefined,
			neighbors: neighbors.length ? neighbors : undefined,
		};
	},
	restore({ resources, findNode, defer }) {
		const terrains = new Map<number, Terrain>();
		const layers = new Map<string, TerrainLayer>();
		const grasses = new Map<string, TerrainGrass>();
		return (node, componentIndex, component, state) => {
			expect(!terrains.has(node.id()), t(text.oneTerrainPerNode));
			const tile = component as Terrain;
			terrains.set(node.id(), tile);
			if (!state) return;
			const [x, z] = list(state.cells, 2).map(value => integer(value, 1, 1024));
			expect(tile.configure(x, z, number(state.spacing ?? 1), integer(state.patchSize ?? 32, 4, 64)), t(text.invalidTerrainConfiguration));
			if (state.lod !== undefined) {
				const lod = record(state.lod, t(text.terrainData));
				expect(tile.setLod(integer(lod.levels ?? tile.lodLevels(), 1, 7), number(lod.distance ?? tile.lodDistance())),
					t(text.invalidTerrainConfiguration));
			}
			const samples = (x + 1) * (z + 1);
			if (state.heights !== undefined)
				expect(tile.setHeights(list(state.heights, samples).map(number)), t(text.invalidTerrainSamples));
			if (state.weights !== undefined)
				expect(tile.setWeights(list(state.weights, 4 * samples).map(number)), t(text.invalidTerrainSamples));
			const savedLayers = list(state.layers ?? []);
			expect(savedLayers.length <= 4, t(text.invalidTerrainLayerConfiguration));
			savedLayers.forEach((value, index) => {
				if (value === null) return;
				const data = record(value, t(text.terrainLayer));
				const texture = data.texture;
				if (texture !== undefined) {
					expect(isAssetReference(texture), t(text.invalidTerrainTextureReference));
					resources.setAsset(node, componentIndex, "terrainTexture." + index, texture);
				}
				const key = JSON.stringify(data);
				let layer = layers.get(key);
				if (!layer) {
					layer = new TerrainLayer();
					expect(layer.configure(data.tint === undefined ? layer.tint() : color(data.tint), "",
						number(data.repeat ?? layer.repeat())), t(text.invalidTerrainLayerConfiguration));
					layers.set(key, layer);
				}
				expect(tile.setLayer(index, layer), t(text.couldNotSetTerrainLayer));
			});
			if (state.grass !== undefined) {
				const data = record(state.grass, t(text.grassConfiguration));
				const key = JSON.stringify(data);
				let grass = grasses.get(key);
				if (!grass) {
					grass = new TerrainGrass();
					const [density, min, max, distance, seed, layer] = grass.parameters();
					expect(grass.configure(data.tint === undefined ? grass.tint() : color(data.tint),
						number(data.density ?? density), number(data.minHeight ?? min), number(data.maxHeight ?? max),
						number(data.drawDistance ?? distance), integer(data.seed ?? seed, -2147483648, 2147483647),
						integer(data.layer ?? layer, -1, 3)), t(text.invalidGrassConfiguration));
					grasses.set(key, grass);
				}
				expect(tile.setGrass(grass), t(text.couldNotSetGrass));
			}
			if (state.grassDensities !== undefined)
				expect(tile.setGrassDensities(list(state.grassDensities, samples).map(number)), t(text.invalidGrassSamples));
			defer(() => {
				for (const reference of list(state.neighbors ?? [])) {
					const neighbor = terrains.get(findNode(reference).id());
					expect(neighbor && neighbor !== tile && tile.connect(neighbor), t(text.invalidTerrainConnection));
				}
			});
		};
	},
	apply({ assets, resources, issues }) {
		return (node, index) => {
			const terrain = node.component(index) as Terrain;
			for (let slot = 0; slot < 4; slot++) {
				const layer = terrain.layer(slot);
				if (!layer) continue;
				const path = layer.texture();
				const saved = resources.asset(node, index, "terrainTexture." + slot);
				const texture = isAssetReference(saved) ? saved : path ? assets.textureReference(path) : undefined;
				if (!texture) continue;
				resources.setAsset(node, index, "terrainTexture." + slot, texture);
				const artifact = assets.textureArtifact(texture);
				const applied = path === (artifact ?? "") || layer.configure(layer.tint(), artifact ?? "", layer.repeat());
				if (!artifact || !applied) {
					if (!applied) layer.configure(layer.tint(), "", layer.repeat());
					issues.push({ node, message: t(text.couldNotLoadTerrainTexture) + " " + texture });
				}
			}
		};
	},
});

registerTerrainTools({
	brush: terrainBrush,
	apply: (component, x, z) => applyTerrainBrush(component as Terrain, x, z),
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
