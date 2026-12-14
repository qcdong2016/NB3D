import type { AssetReference } from "./reference";
import { readModelArtifact, modelMaterials } from "./model-info";
import { t } from "../i18n";
import { SceneReferences } from "../scene/scene-references";

export function instantiateModel(artifact: string, reference: AssetReference, name: string) {
	const info = readModelArtifact(artifact);
	if (!info) throw new Error(t("invalidModelArtifact"));
	const resources = new SceneReferences();
	const root = new Node();
	root.setName(name);
	const nodes = new Map<number, Node>();
	for (const [id, data] of Object.entries(info.nodes)) {
		const node = new Node();
		node.setName(data.name || t("modelNode", { index: id }));
		node.setLocal(new Matrix(...data.matrix));
		nodes.set(Number(id), node);
	}
	for (const id of info.roots) root.addChild(nodes.get(id)!);
	for (const [id, data] of Object.entries(info.nodes)) {
		const node = nodes.get(Number(id))!;
		for (const child of data.children) node.addChild(nodes.get(child)!);
	}

	const minimum = [Infinity, Infinity, Infinity];
	const maximum = [-Infinity, -Infinity, -Infinity];
	const meshes = new Map<number, Mesh>();
	const materials = new Map<number, StandardMaterial | undefined>();
	for (const [id, data] of Object.entries(info.nodes)) {
		if (data.part === undefined) continue;
		const node = nodes.get(Number(id))!;
		let mesh = meshes.get(data.part);
		if (!mesh) {
			mesh = ModelAsset.loadMesh(artifact, data.part);
			if (!mesh) throw new Error(t("couldNotLoadMesh") + " " + reference);
			meshes.set(data.part, mesh);
		}
		resources.setMesh(node, node.componentCount(), reference, data.part);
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
		for (const target of targets) player.addTarget(nodes.get(target)!, target);
		resources.setAnimationClip(root, root.componentCount(), reference, 0);
		root.addComponent(player);
	}
	const valid = Number.isFinite(minimum[0]) && Number.isFinite(maximum[0]);
	const center = valid ? new Vector3((minimum[0] + maximum[0]) / 2, (minimum[1] + maximum[1]) / 2,
		(minimum[2] + maximum[2]) / 2) : new Vector3();
	const extent = valid ? Math.max(...maximum.map((value, axis) => value - minimum[axis])) : 0;
	return { root, resources, center, extent };
}
