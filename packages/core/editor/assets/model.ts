import { t } from "../i18n";
import { text } from "../text";
import { documentVersion, type NodeUid, type SavedObject } from "../scene/scene-document";
import { serializeTransform } from "../scene/document-transform";
import { currentMesh, meshDrawable, SceneReferences } from "../scene/scene-references";
import { modelSubassetName, type IndexedModelSubasset, type ModelInfo, type ModelSubassetWithGuid } from "./model-info";
import { subassetReference } from "./reference";

// Local IDs only need to be unique within the prefab. Reserve zero for the wrapper root.
function nodeUid(id: number): NodeUid {
	return `nid://${(id + 1).toString(16).padStart(12, "0")}`;
}

type IndexedMesh = Extract<ModelSubassetWithGuid, { kind: "mesh" }>;

function rendererState(mesh: IndexedMesh, materials: readonly ModelSubassetWithGuid[]) {
	return {
		mesh: subassetReference(mesh),
		materials: mesh.data.materials.map(index => index < 0 ? null : subassetReference(materials[index])),
	};
}

// Link after .meta allocation so a copied model always uses its own subasset GUIDs.
export function linkModelSubassets(info: ModelInfo, children: ModelSubassetWithGuid[]): IndexedModelSubasset[] {
	const meshes = children.filter(child => child.kind === "mesh");
	const materials = children.filter(child => child.kind === "material");
	const skeletons = children.filter(child => child.kind === "skeleton");
	const clip = children.find(child => child.kind === "clip");
	return children.map(child => {
		if (child.kind !== "prefab") return child;
		const root = nodeUid(-1);
		const objects: SavedObject[] = [{ type: "Node", id: root, name: child.data.name }];
		const pending = info.roots.map((id, order) => ({ id, parent: root, order }));
		for (const { id, parent, order } of pending) {
			const data = info.nodes[id];
			const node = nodeUid(id);
			objects.push({ type: "Node", id: node, parent, order, name: data.name || t(text.modelNode, { index: id }),
				...serializeTransform(new Matrix(...data.matrix)) });
			data.children.forEach((id, order) => pending.push({ id, parent: node, order }));
			if (data.part === undefined) continue;
			const mesh = meshes[data.part];
			const state = rendererState(mesh, materials);
			const skin = mesh.data.skeleton;
			if (skin === undefined) objects.push({ type: "InstancedMeshDrawable", node, state });
			else {
				const skeleton = skeletons[skin];
				const joints = Array.from({ length: skeleton.resource.jointCount() },
					(_, index) => nodeUid(skeleton.resource.jointNode(index)));
				objects.push({ type: "SkinMeshDrawable", node, state: { ...state, skeleton: subassetReference(skeleton), joints } });
			}
		}
		if (clip) {
			const targets = new Set(info.clips.flatMap(item => item.targets));
			objects.push({ type: "AnimationPlayer", node: root, state: { clip: subassetReference(clip),
				targets: Array.from(targets, bone => ({ node: nodeUid(bone), bone })) } });
		}
		return { ...child, document: { version: documentVersion, kind: "prefab", root, objects } };
	});
}

// A mesh dragged on its own is a static instance, even when the source part has skin weights.
export function instantiateMeshPart(item: IndexedMesh, children: readonly IndexedModelSubasset[]) {
	const root = new Node();
	root.setName(modelSubassetName(item));
	root.addComponent(new InstancedMeshDrawable());
	const resources = new SceneReferences();
	const state = rendererState(item, children.filter(child => child.kind === "material"));
	resources.setMesh(root, 0, state.mesh);
	resources.setMaterialSlots(root, 0, state.materials);
	return { root, resources };
}

export function modelBounds(root: Node) {
	const minimum = [Infinity, Infinity, Infinity];
	const maximum = [-Infinity, -Infinity, -Infinity];
	const nodes = [root];
	for (const node of nodes) {
		for (let i = 0; i < node.childCount(); i++) nodes.push(node.child(i)!);
		for (let i = 0; i < node.componentCount(); i++) {
			const mesh = currentMesh(meshDrawable(node, i));
			if (!mesh) continue;
			const box = mesh.bounds().transform(node.worldMatrix());
			if (!box.valid()) continue;
			const low = box.min(), high = box.max();
			[low.x, low.y, low.z].forEach((value, axis) => minimum[axis] = Math.min(minimum[axis], value));
			[high.x, high.y, high.z].forEach((value, axis) => maximum[axis] = Math.max(maximum[axis], value));
		}
	}
	const valid = Number.isFinite(minimum[0]) && Number.isFinite(maximum[0]);
	const center = valid ? new Vector3((minimum[0] + maximum[0]) / 2, (minimum[1] + maximum[1]) / 2,
		(minimum[2] + maximum[2]) / 2) : new Vector3();
	const extent = valid ? Math.max(...maximum.map((value, axis) => value - minimum[axis])) : 0;
	return { center, extent };
}
