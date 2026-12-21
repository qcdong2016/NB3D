import { textureFormats } from "./texture-settings";
import type { AssetReference } from "../../../editor_app/editor/assets/reference";
import type { SavedDocument } from "../../../editor_app/editor/scene/scene-document";
import { t } from "../../../editor_app/editor/i18n";
import { text } from "../../../editor_app/editor/text";
import { isRecord } from "../../../editor_app/editor/assets/files";

type ModelNode = {
	name: string;
	matrix: ConstructorParameters<typeof Matrix>;
	children: number[];
} & ({ part?: undefined; materials?: undefined } | { part: number; materials: number[] });

type MeshPart = {
	name: string;
	sourceId?: string;
	vertices: number;
	triangles: number;
	subMeshes: number;
	skeleton?: number;
};

type MaterialPart = { name: string; reference: AssetReference; sourceId?: string } | {
	name: string;
	sourceId?: string;
	baseColor: [number, number, number, number];
	texture?: number;
	alphaMode: number;
	doubleSided: boolean;
};

type TexturePart = { format: number; name: string; sourceId?: string; width: number; height: number };
type SkeletonPart = { name: string; sourceId: string };
type ClipPart = { name: string; sourceId?: string; duration: number; targets: number[] };

export type ModelSubasset =
	| { kind: "prefab"; index: number; data: { name: string; sourceId: string; nodeCount: number } }
	| { kind: "skeleton"; index: number; data: SkeletonPart; resource: Skeleton }
	| { kind: "mesh"; index: number; data: MeshPart }
	| { kind: "material"; index: number; data: MaterialPart }
	| { kind: "texture"; index: number; data: TexturePart }
	| { kind: "clip"; index: number; data: ClipPart };

export function modelSubassets(info: ModelInfo, name: string, artifact: string): ModelSubasset[] {
	const skeletons = info.skeletons.map((data, index) => {
		const resource = ModelAsset.loadSkeleton(artifact, index);
		if (!resource || (resource.rootNode() >= 0 && !info.nodes[resource.rootNode()]))
			throw new Error(t(text.invalidModelArtifact));
		for (let joint = 0; joint < resource.jointCount(); ++joint)
			if (!info.nodes[resource.jointNode(joint)]) throw new Error(t(text.invalidModelArtifact));
		return { kind: "skeleton" as const, index, data, resource };
	});
	return [
		{ kind: "prefab", index: 0, data: { name, sourceId: "prefab", nodeCount: Object.keys(info.nodes).length } },
		...skeletons,
		...info.parts.map((data, index) => ({ kind: "mesh" as const, index, data })),
		...info.materials.map((data, index) => ({ kind: "material" as const, index, data })),
		...info.textures.map((data, index) => ({ kind: "texture" as const, index, data })),
		...info.clips.map((data, index) => ({ kind: "clip" as const, index, data })),
	];
}

export type ModelSubassetWithGuid = ModelSubasset & { guid: string };
export type IndexedModelSubasset = Exclude<ModelSubassetWithGuid, { kind: "prefab" }>
	| (Extract<ModelSubassetWithGuid, { kind: "prefab" }> & { document: SavedDocument });

export function modelSubassetName(asset: ModelSubasset) {
	const names = { prefab: text.modelPrefabType, skeleton: text.modelSkeletonName,
		mesh: text.modelMeshName, material: text.modelMaterialName, texture: text.modelTextureName, clip: text.unnamedAnimationClip } as const;
	return asset.data.name || t(names[asset.kind], { index: asset.index + 1 });
}

export function modelSubassetKey(asset: IndexedModelSubasset) {
	return `@model/${asset.guid}`;
}

export type ModelInfo = {
	kind: "model";
	nodes: Record<string, ModelNode>;
	roots: number[];
	clips: ClipPart[];
	skeletons: SkeletonPart[];
	parts: MeshPart[];
	materials: MaterialPart[];
	textures: TexturePart[];
	meshes: number;
	triangles: number;
};

const index = (value: unknown): value is number =>
	typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const indices = (value: unknown): value is number[] => Array.isArray(value) && value.every(index);

export function readModelInfo(value: unknown): ModelInfo | undefined {
	if (!isRecord(value) || value.kind !== "model" || !isRecord(value.nodes) || !indices(value.roots) ||
		!value.roots.length || !Array.isArray(value.clips) || !index(value.meshes) || !index(value.triangles)) return;
	const { parts, materials, textures, skeletons } = value;
	if (!Array.isArray(skeletons) || !Array.isArray(parts) || parts.length !== value.meshes ||
		!Array.isArray(materials) || !Array.isArray(textures)) return;
	if (parts.some(part => !isRecord(part) || typeof part.name !== "string" ||
		!index(part.vertices) || !index(part.triangles) || !index(part.subMeshes) ||
		(part.skeleton !== undefined && (!index(part.skeleton) || part.skeleton >= skeletons.length)))) return;
	if (materials.some(material => !isRecord(material) || typeof material.name !== "string" ||
		!Array.isArray(material.baseColor) || material.baseColor.length !== 4 ||
		!material.baseColor.every(component => typeof component === "number" && Number.isFinite(component)) ||
		!index(material.alphaMode) || material.alphaMode > 2 || typeof material.doubleSided !== "boolean" ||
		(material.texture !== undefined && (!index(material.texture) || material.texture >= textures.length)))) return;
	if (textures.some(texture => !isRecord(texture) || typeof texture.name !== "string" ||
		!index(texture.format) || !textureFormats.has(texture.format) ||
		!index(texture.width) || !texture.width || !index(texture.height) || !texture.height)) return;
	const nodes = value.nodes;
	const hasNode = (id: number) => Object.hasOwn(nodes, id);
	if (skeletons.some(skin => !isRecord(skin) || typeof skin.name !== "string" || typeof skin.sourceId !== "string")) return;
	for (const node of Object.values(nodes)) {
		if (!isRecord(node) || typeof node.name !== "string" || !Array.isArray(node.matrix) || node.matrix.length !== 16 ||
			!node.matrix.every(value => typeof value === "number" && Number.isFinite(value)) ||
			!indices(node.children) || !node.children.every(hasNode)) return;
		if (node.part === undefined) {
			if (node.materials !== undefined) return;
			continue;
		}
		if (!index(node.part) || node.part >= parts.length || !Array.isArray(node.materials) ||
			node.materials.length !== parts[node.part].subMeshes ||
			node.materials.some(slot => slot !== -1 && (!index(slot) || slot >= materials.length))) return;
	}
	if (!value.roots.every(hasNode) || value.clips.some(clip => !isRecord(clip) || typeof clip.name !== "string" ||
		typeof clip.duration !== "number" || !Number.isFinite(clip.duration) || clip.duration < 0 ||
		!indices(clip.targets) || !clip.targets.every(hasNode))) return;
	const reachable = new Set<number>();
	const pending = [...value.roots];
	while (pending.length) {
		const id = pending.pop()!;
		if (reachable.has(id)) return;
		reachable.add(id);
		for (const child of (nodes[id] as ModelNode).children) pending.push(child);
	}
	if (reachable.size !== Object.keys(nodes).length) return;
	return value as ModelInfo;
}

export function modelTexturePath(artifact: string, index: number) {
	const output = artifact + ".texture-" + index + ".ktx2";
	if (Filesystem.pathKind(output) === "file") return output;
	const temporary = output + ".tmp-" + Filesystem.randomToken();
	try {
		if (ModelAsset.exportTexture(artifact, index, temporary) && Filesystem.rename(temporary, output)) return output;
	} finally {
		Filesystem.remove(temporary);
	}
}
