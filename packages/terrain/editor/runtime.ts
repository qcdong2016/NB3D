import { createSignal } from "solid-js";
import { errorMessage } from "../../editor_app/editor/assets/database";
import { isAssetReference, type AssetReference } from "../../editor_app/editor/assets/reference";
import { t } from "../../editor_app/editor/i18n";
import { projects } from "../../editor_app/editor/project/store";
import type { SceneReferences, ResourceIssue, SceneAssets } from "../../editor_app/editor/scene/scene-references";
import { document, editor } from "../../editor_app/editor/scene/editor-scene";
import { text } from "./text";

interface Tile {
	terrain: Terrain;
	node: Node;
	key: AssetReference;
	data: TerrainData;
}

const scenes = new WeakMap<SceneReferences, Map<number, Tile>>();
const [revision, refresh] = createSignal(0);
const loading = new Set<AssetReference>();

export function terrainTiles() {
	return scenes.get(document().resources)?.values() ?? [];
}

export function currentTile(node: Node) {
	revision();
	return scenes.get(document().resources)?.get(node.id());
}

export function snapshot(tile: Tile): TerrainData {
	return tile.terrain.snapshotData()!;
}

export function connected(tile: Tile) {
	const group = new Set([tile]);
	for (const { terrain } of group) {
		for (let i = 0; i < terrain.neighborCount(); i++) {
			const neighbor = terrain.neighborNode(i);
			const other = neighbor && currentTile(neighbor);
			if (other) group.add(other);
		}
	}
	return group;
}

// Keep large native sample arrays off the JS heap while dragging a brush.
export function stage(tile: Tile, data?: TerrainData) {
	const resources = document().resources;
	const hash = resources.edits.get(tile.key)?.hash ?? projects.assetEntry(tile.key)?.nativeHash ?? "";
	resources.edits.set(tile.key, { hash, read: data ? () => data : () => snapshot(tile) });
}

export function painted(tiles: Set<Tile>) {
	const all = scenes.get(document().resources);
	const keys = new Set<AssetReference>();
	for (const tile of tiles) {
		stage(tile);
		keys.add(tile.key);
	}
	if (all && [...all.values()].some(tile => !tiles.has(tile) && keys.has(tile.key))) editor.refreshReferences();
}

export function terrainLoader(resources: SceneReferences, assets: SceneAssets, issues: ResourceIssue[]) {
	const tiles = new Map<number, Tile>();
	const layers = new Set<TerrainLayer>();
	const prefabs = new Map<AssetReference, Node>();
	// Reconfiguration replaces native buffers. Freeze pending edits before touching any tile.
	for (const [key, edit] of resources.edits) {
		const value = edit.read();
		resources.edits.set(key, { hash: edit.hash, read: () => value });
	}
	scenes.set(resources, tiles);
	return {
		connect(a: Terrain, b: Terrain) {
			const first = tiles.get(a.getNode()!.id()), second = tiles.get(b.getNode()!.id());
			return first && second && first.key !== second.key && a.connect(b);
		},
		finish() { if (resources === document().resources) refresh(value => value + 1); },
		load(node: Node, index: number, terrain: Terrain) {
			const key = resources.asset(node, index, "data");
			if (!isAssetReference(key)) return terrain.clearData();
			const data = resources.edits.get(key)?.read() ?? projects.assetEntry(key)?.nativeAsset;
			if (!(data instanceof TerrainData) || loading.has(key) || !terrain.setData(data)) {
				terrain.clearData();
				issues.push({ node, message: t(text.noData) + " " + key });
				return;
			}
			tiles.set(node.id(), { node, key, data, terrain });
			for (let i = 0; i < 4; ++i) {
				const reference = data.layerReference(i);
				if (!reference) continue;
				const layer = isAssetReference(reference) && projects.assetEntry(reference)?.nativeAsset;
				if (!(layer instanceof TerrainLayer)) {
					issues.push({ node, message: t(text.invalidTerrainLayerConfiguration) + " " + reference });
					continue;
				}
				if (!layers.has(layer)) {
					const texture = layer.texture();
					const artifact = isAssetReference(texture) && assets.textureArtifact(texture);
					if (texture && (!artifact || !layer.resolveTexture(artifact))) {
						layer.resolveTexture("");
						issues.push({ node, message: t(text.couldNotLoadTerrainTexture) + " " + texture });
					}
					layers.add(layer);
				}
				terrain.setLayer(i, layer);
			}
			loading.add(key);
			try {
				for (let i = 0; i < data.prototypeCount(); ++i) {
					const prefab = data.prefabReference(i);
					try {
						if (!isAssetReference(prefab)) throw new Error(t(text.missingPrefab));
						let root = prefabs.get(prefab);
						if (!root) {
							const instance = projects.readDocument(prefab, "prefab");
							if (instance.issues.length) throw new Error(instance.issues[0].message);
							root = instance.root;
							prefabs.set(prefab, root);
						}
						if (!terrain.bindPrefab(i, root)) throw new Error(t(text.missingPrefab));
					} catch (error) {
						issues.push({ node, message: errorMessage(error) + " " + prefab });
					}
				}
			} finally { loading.delete(key); }
		},
	};
}
