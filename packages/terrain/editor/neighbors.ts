import { batch, createSignal } from "solid-js";
import { parentPath } from "../../editor_app/editor/assets/files";
import { t } from "../../editor_app/editor/i18n";
import { updateProject } from "../../editor_app/editor/project/state";
import { projects } from "../../editor_app/editor/project/store";
import { document, editor, locateNode, runtimeDocument, select, reportSceneError } from "../../editor_app/editor/scene/editor-scene";
import { connected, currentTile, terrainTiles } from "./runtime";
import { text } from "./text";

export const [fillNeighbors, setFillNeighbors] = createSignal(true);
export const [addressMode, setAddressMode] = createSignal<"clamp" | "mirror">("clamp");

export function createTerrainAsset(folder = "Assets", data?: TerrainData) {
	let suffix = 0;
	let path = folder + "/TerrainData.terraindata";
	while (projects.assetEntryAtPath(path)) path = folder + "/TerrainData" + ++suffix + ".terraindata";
	return projects.createNativeAsset(path, data);
}

interface Slot {
	center: Vector3;
	width: number;
	depth: number;
}

function slots(terrain: Terrain): Slot[] {
	const node = terrain.getNode();
	if (!node || !terrain.brushEditable() || !currentTile(node) || runtimeDocument()) return [];
	const world = node.worldMatrix();
	const width = terrain.cellsX() * terrain.spacing(), depth = terrain.cellsZ() * terrain.spacing();
	const candidates = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([x, z]) => ({
		center: new Vector3(world._41 + (x + 0.5) * width, world._42, world._43 + (z + 0.5) * depth),
		width, depth,
	}));
	// Include unconnected tiles and transformed footprints when checking for overlap.
	const tolerance = terrain.spacing() * 0.001;
	for (const other of terrainTiles()) {
		if (other.node.id() === node.id()) continue;
		const m = other.node.worldMatrix();
		const w = other.terrain.cellsX() * other.terrain.spacing(), d = other.terrain.cellsZ() * other.terrain.spacing();
		const x = m._41 + (m._11 * w + m._31 * d) / 2, z = m._43 + (m._13 * w + m._33 * d) / 2;
		const extentX = (width + Math.abs(m._11 * w) + Math.abs(m._31 * d)) / 2;
		const extentZ = (depth + Math.abs(m._13 * w) + Math.abs(m._33 * d)) / 2;
		for (let i = candidates.length - 1; i >= 0; --i) {
			const c = candidates[i].center;
			if (Math.abs(c.x - x) < extentX - tolerance && Math.abs(c.z - z) < extentZ - tolerance)
				candidates.splice(i, 1);
		}
	}
	return candidates;
}

function contains(slot: Slot, x: number, z: number) {
	return Math.abs(x - slot.center.x) < slot.width / 2 && Math.abs(z - slot.center.z) < slot.depth / 2;
}

export function hitNeighbor(component: Component, eye: Vector3, direction: Vector3): Vector3 | Node | undefined {
	const camera = editor.sceneCamera;
	let nearest = camera.farClip;
	let target: Vector3 | Node | undefined;
	if (Math.abs(direction.y) > 1e-7) {
		for (const slot of slots(component as Terrain)) {
			const depth = (slot.center.y - eye.y) / direction.y;
			if (depth >= camera.nearClip && depth < nearest &&
				contains(slot, eye.x + direction.x * depth, eye.z + direction.z * depth)) {
				nearest = depth;
				target = slot.center;
			}
		}
	}

	// Pick the actual surface, including hills that obscure part of a placement slot.
	const lengthSquared = direction.x ** 2 + direction.y ** 2 + direction.z ** 2;
	for (const { node, terrain } of terrainTiles()) {
		if (!(camera.cullingMask & (1 << node.layer))) continue;
		const hit = terrain.raycast(eye, direction, false);
		if (!hit.length) continue;
		const depth = ((hit[0] - eye.x) * direction.x + (hit[1] - eye.y) * direction.y +
			(hit[2] - eye.z) * direction.z) / lengthSquared;
		if (depth >= camera.nearClip && depth < nearest) {
			nearest = depth;
			target = node;
		}
	}
	return target;
}

export function drawNeighbors(gizmos: Gizmos, component: Component, hover?: Vector3) {
	gizmos.matrix = Matrix.identity();
	gizmos.depthTest = false;
	for (const slot of slots(component as Terrain)) {
		const { center, width, depth } = slot;
		const active = hover && contains(slot, hover.x, hover.z);
		const point = (x: number, z: number) => new Vector3(center.x + x, center.y, center.z + z);
		const quad = (w: number, d: number, outline = false) => {
			const a = point(-w, -d), b = point(-w, d), c = point(w, d), e = point(w, -d);
			gizmos.drawTriangle(a, b, c);
			gizmos.drawTriangle(a, c, e);
			if (outline) {
				gizmos.color = active ? new Color(1, 1, 1) : new Color(0.36, 0.82, 1);
				gizmos.drawLine(a, b);
				gizmos.drawLine(b, c);
				gizmos.drawLine(c, e);
				gizmos.drawLine(e, a);
			}
		};
		gizmos.color = active ? new Color(0.18, 0.86, 0.65, 0.48) : new Color(0.15, 0.58, 0.95, 0.24);
		quad(width / 2, depth / 2, true);
		const arm = Math.min(width, depth) * (active ? 0.105 : 0.08);
		quad(arm, arm * 0.16);
		quad(arm * 0.16, arm);
	}
}

export function activateNeighbor(component: Component, target: Vector3 | Node) {
	if (runtimeDocument()) return;
	if (target instanceof Node) {
		const tile = currentTile(target);
		if (!tile || target.id() === component.getNode()?.id() || !document().root.contains(target)) return;
		batch(() => {
			select(target);
			locateNode(target);
			editor.focusTerrain(target, tile.terrain);
		});
		return;
	}
	createNeighbor(component as Terrain, target);
}

function createNeighbor(source: Terrain, point: Vector3) {
	const owner = source.getNode();
	const tile = owner && currentTile(owner);
	const slot = slots(source).find(candidate => contains(candidate, point.x, point.z));
	if (!owner || !tile || !slot) return;
	const { root, resources } = document();
	const parent = owner.id() === root.id() ? root : owner.parent();
	if (!parent || !root.contains(parent)) return;
	const node = new Node();
	const terrain = node.createComponent(Terrain);
	if (!terrain) return;
	const { center, width, depth } = slot;
	const origin = new Vector3(center.x - width / 2, center.y, center.z - depth / 2);
	node.layer = owner.layer;
	node.setLocal(parent.worldMatrix().inverse().mul(Matrix.translate(origin)));
	parent.addChild(node);
	try {
		if (!terrain.initializeNeighbor(source)) throw new Error(t(text.terrainConnectionFailed));
		for (let i = 0; i < owner.componentCount(); ++i) {
			const original = owner.component(i);
			if (!(original instanceof TerrainCollider)) continue;
			const collider = node.createComponent(TerrainCollider)!;
			collider.collisionLayer = original.collisionLayer;
			collider.isTrigger = original.isTrigger;
			collider.friction = original.friction;
			collider.restitution = original.restitution;
			collider.center = original.center;
			break;
		}
		const group = connected(tile);
		const used = new Set([...group].map(item => item.key));
		for (const other of terrainTiles()) {
			if (other === tile || (used.has(other.key) && !group.has(other))) continue;
			if (other.terrain.connect(terrain)) used.add(other.key);
		}
		if (fillNeighbors()) terrain.fillFromNeighbors(addressMode() === "mirror");
		const folder = parentPath(projects.assetPath(tile.key)) || "Assets";
		const key = createTerrainAsset(folder, terrain.snapshotData()!);
		node.setName(t(text.terrain) + " (" + Math.round(origin.x / width) + ", " + Math.round(origin.z / depth) + ")");
		resources.setAsset(node, terrain.nodeIndex(), "data", key);
	} catch (error) {
		terrain.clearData();
		node.removeFromParent();
		reportSceneError(error);
		return;
	}
	batch(() => {
		updateProject();
		editor.resourceEdited();
	});
}
