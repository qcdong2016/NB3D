import { standardMaterial } from "./materials";
import { t } from "../../../editor_app/editor/i18n";
import { text } from "../../../editor_app/editor/text";
import { prefabVersion, type NodeUid, type SavedObject } from "../../../editor_app/editor/scene/scene-document";
import { serializeTransform } from "../../../editor_app/editor/scene/document-transform";
import { SceneReferences } from "../../../editor_app/editor/scene/scene-references";
import { modelSubassetName, type IndexedModelSubasset, type ModelInfo, type ModelSubassetWithGuid } from "./model-info";
import { subassetReference } from "../../../editor_app/editor/assets/reference";

// Local IDs only need to be unique within the prefab. Reserve zero for the wrapper root.
function nodeUid(id: number): NodeUid {
	return `nid://${(id + 1).toString(16).padStart(12, "0")}`;
}

type IndexedMesh = Extract<ModelSubassetWithGuid, { kind: "mesh" }>;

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
			const properties = {
				mesh: subassetReference(mesh),
				materials: data.materials.map(index => {
					if (index < 0) return standardMaterial;
					const material = materials[index];
					return "reference" in material.data ? material.data.reference : subassetReference(material);
				}),
			};
			const skin = mesh.data.skeleton;
			if (skin === undefined) objects.push({ type: "StaticMeshRenderer", node, id: `cid://${node.slice(6)}`, properties });
			else {
				const skeleton = skeletons[skin];
				const joints = Array.from({ length: skeleton.resource.jointCount() },
					(_, index) => nodeUid(skeleton.resource.jointNode(index)));
				objects.push({ type: "SkinnedMeshRenderer", node, id: `cid://${node.slice(6)}`, properties: { ...properties, skeleton: subassetReference(skeleton), joints: joints.map(node => ({ node })) } });
			}
		}
		if (clip) {
			const targets = new Set(info.clips.flatMap(item => item.targets));
			objects.push({ type: "AnimationPlayer", node: root, id: "cid://000000000000", properties: {
				clip: subassetReference(clip), targetNodes: Array.from(targets, bone => ({ node: nodeUid(bone) })), targetBones: [...targets],
			} });
		}
		return { ...child, document: { version: prefabVersion, root, objects } };
	});
}

// A mesh dragged on its own is a static instance, even when the source part has skin weights.
export function instantiateMeshPart(item: IndexedMesh) {
	const root = new Node();
	root.setName(modelSubassetName(item));
	root.addComponent(new StaticMeshRenderer());
	const resources = new SceneReferences();
	resources.setAsset(root, 0, "mesh", subassetReference(item));
	resources.setAsset(root, 0, "materials", Array<typeof standardMaterial>(item.data.subMeshes).fill(standardMaterial));
	return { root, resources };
}

export function modelBounds(root: Node | readonly Node[], visibleOnly = false) {
	const minimum = [Infinity, Infinity, Infinity];
	const maximum = [-Infinity, -Infinity, -Infinity];
	const nodes = root instanceof Node ? [root] : [...root];
	const seen = new Set<number>();
	for (const node of nodes) {
		if (seen.has(node.id())) continue;
		seen.add(node.id());
		let hasBounds = false;
		for (let i = 0; i < node.childCount(); i++) {
			const child = node.child(i);
			if (child && (!visibleOnly || child.editorVisible())) nodes.push(child);
		}
		for (let i = 0; i < node.componentCount(); i++) {
			const renderer = node.component(i);
			if (!(renderer instanceof StaticMeshRenderer || renderer instanceof SkinnedMeshRenderer)) continue;
			const local = renderer.localBounds();
			if (!local.valid()) continue;
			const box = local.transform(node.worldMatrix());
			if (!box.valid()) continue;
			hasBounds = true;
			const low = box.min(), high = box.max();
			[low.x, low.y, low.z].forEach((value, axis) => minimum[axis] = Math.min(minimum[axis], value));
			[high.x, high.y, high.z].forEach((value, axis) => maximum[axis] = Math.max(maximum[axis], value));
		}
		if (!hasBounds && !(root instanceof Node) && !node.childCount()) {
			const world = node.worldMatrix();
			[world._41, world._42, world._43].forEach((value, axis) => {
				minimum[axis] = Math.min(minimum[axis], value);
				maximum[axis] = Math.max(maximum[axis], value);
			});
		}
	}
	const valid = Number.isFinite(minimum[0]) && Number.isFinite(maximum[0]);
	const center = valid ? new Vector3((minimum[0] + maximum[0]) / 2, (minimum[1] + maximum[1]) / 2,
		(minimum[2] + maximum[2]) / 2) : new Vector3();
	const size = valid ? maximum.map((value, axis) => value - minimum[axis]) : [0, 0, 0];
	return { center, extent: Math.max(...size), radius: Math.hypot(...size) / 2 };
}
