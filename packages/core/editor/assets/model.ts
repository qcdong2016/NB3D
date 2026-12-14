import type { AssetEntry } from "./database";
import { assetReference, subassetReference } from "./reference";
import { modelMaterials } from "./model-info";
import { t } from "../i18n";
import { SceneReferences } from "../scene/scene-references";

export function instantiateModel(entry: AssetEntry, name: string, meshPart?: number) {
	const { artifact, imported: info, subassets } = entry;
	if (info?.kind !== "model" || !artifact || !subassets || (meshPart !== undefined && !info.parts[meshPart]))
		throw new Error(t("invalidModelArtifact"));
	const reference = assetReference(entry);
	const parts = info.parts;
	const byKind = {
		mesh: new Map<number, string>(), material: new Map<number, string>(),
		texture: new Map<number, string>(), clip: new Map<number, string>(),
	};
	for (const child of subassets) byKind[child.kind].set(child.index, child.guid);
	function childReference(kind: keyof typeof byKind, index: number) {
		const guid = byKind[kind].get(index);
		if (!guid) throw new Error(t("invalidModelArtifact"));
		return subassetReference({ guid });
	}
	function setRendererReferences(node: Node, part: number) {
		const index = node.componentCount();
		resources.setMesh(node, index, childReference("mesh", part));
		resources.setMaterialSlots(node, index, parts[part].materials.map(slot =>
			slot < 0 ? null : childReference("material", slot)));
	}
	const resources = new SceneReferences();
	const root = new Node();
	root.setName(name);
	if (meshPart !== undefined) {
		const mesh = ModelAsset.loadMesh(artifact, meshPart, true);
		if (!mesh) throw new Error(t("couldNotLoadMesh") + " " + reference);
		const drawable = new InstancedMeshDrawable();
		drawable.setMesh(mesh);
		modelMaterials(artifact, info, meshPart, new Map()).forEach((material, slot) => drawable.setMaterial(slot, material));
		setRendererReferences(root, meshPart);
		root.addComponent(drawable);
		const box = mesh.bounds();
		const low = box.min(), high = box.max();
		return {
			root, resources,
			center: box.valid() ? new Vector3((low.x + high.x) / 2, (low.y + high.y) / 2, (low.z + high.z) / 2) : new Vector3(),
			extent: box.valid() ? Math.max(high.x - low.x, high.y - low.y, high.z - low.z) : 0,
		};
	}

	const nodes = new Map<number, Node>();
	for (const [id, data] of Object.entries(info.nodes)) {
		const key = Number(id);
		const node = new Node();
		node.setName(data.name || t("modelNode", { index: id }));
		node.setLocal(new Matrix(...data.matrix));
		nodes.set(key, node);
	}
	for (const id of info.roots) {
		const node = nodes.get(id);
		if (node) root.addChild(node);
	}
	for (const [id, node] of nodes) {
		for (const childId of info.nodes[id].children) {
			const child = nodes.get(childId);
			if (child) node.addChild(child);
		}
	}

	const minimum = [Infinity, Infinity, Infinity];
	const maximum = [-Infinity, -Infinity, -Infinity];
	const meshes = new Map<number, Mesh>();
	const materials = new Map<number, StandardMaterial | undefined>();
	for (const [id, node] of nodes) {
		const data = info.nodes[id];
		if (data.part === undefined) continue;
		let mesh = meshes.get(data.part);
		if (!mesh) {
			mesh = ModelAsset.loadMesh(artifact, data.part);
			if (!mesh) throw new Error(t("couldNotLoadMesh") + " " + reference);
			meshes.set(data.part, mesh);
		}
		setRendererReferences(node, data.part);
		const slots = modelMaterials(artifact, info, data.part, materials);
		if (data.joints) {
			const drawable = new SkinMeshDrawable();
			drawable.setMesh(mesh);
			slots.forEach((material, slot) => drawable.setMaterial(slot, material));
			data.joints.forEach((joint, index) => drawable.setJoint(index, nodes.get(joint)!));
			node.addComponent(drawable);
		} else {
			const drawable = new InstancedMeshDrawable();
			drawable.setMesh(mesh);
			slots.forEach((material, slot) => drawable.setMaterial(slot, material));
			node.addComponent(drawable);
		}
		const box = mesh.bounds().transform(node.worldMatrix());
		if (box.valid()) {
			const low = box.min(), high = box.max();
			[low.x, low.y, low.z].forEach((value, axis) => minimum[axis] = Math.min(minimum[axis], value));
			[high.x, high.y, high.z].forEach((value, axis) => maximum[axis] = Math.max(maximum[axis], value));
		}
	}
	if (info.clips.length) {
		const clip = ModelAsset.loadClip(artifact, 0);
		if (!clip) throw new Error(t("couldNotLoadAnimation") + " " + reference);
		const player = new AnimationPlayer();
		player.setClip(clip);
		const targets = new Set(info.clips.flatMap(clip => clip.targets));
		for (const target of targets) {
			const node = nodes.get(target);
			if (node) player.addTarget(node, target);
		}
		resources.setAnimationClip(root, root.componentCount(), childReference("clip", 0));
		root.addComponent(player);
	}
	const valid = Number.isFinite(minimum[0]) && Number.isFinite(maximum[0]);
	const center = valid ? new Vector3((minimum[0] + maximum[0]) / 2, (minimum[1] + maximum[1]) / 2,
		(minimum[2] + maximum[2]) / 2) : new Vector3();
	const extent = valid ? Math.max(...maximum.map((value, axis) => value - minimum[axis])) : 0;
	return { root, resources, center, extent };
}
