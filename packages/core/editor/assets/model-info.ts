import { t } from "../i18n";
import { isRecord } from "./files";

type ModelNode = {
	name: string;
	matrix: ConstructorParameters<typeof Matrix>;
	children: number[];
	part?: number;
	joints?: number[];
};

type MeshPart = {
	name: string;
	vertices: number;
	triangles: number;
	subMeshes: number;
	skinned: boolean;
	materials: number[];
};

type MaterialPart = {
	name: string;
	baseColor: [number, number, number, number];
	texture?: number;
	alphaMode: number;
	doubleSided: boolean;
};

type TexturePart = { name: string; width: number; height: number };
type ClipPart = { name: string; duration: number; targets: number[] };

export type ModelSubasset =
	| { kind: "mesh"; index: number; data: MeshPart }
	| { kind: "material"; index: number; data: MaterialPart }
	| { kind: "texture"; index: number; data: TexturePart }
	| { kind: "clip"; index: number; data: ClipPart };

export type ModelSubassetId = Pick<ModelSubasset, "kind" | "index">;

export function modelSubassets(info: ModelInfo): ModelSubasset[] {
	return [
		...info.parts.map((data, index) => ({ kind: "mesh" as const, index, data })),
		...info.materials.map((data, index) => ({ kind: "material" as const, index, data })),
		...info.textures.map((data, index) => ({ kind: "texture" as const, index, data })),
		...info.clips.map((data, index) => ({ kind: "clip" as const, index, data })),
	];
}

export function findModelSubasset(info: ModelInfo, { kind, index }: ModelSubassetId): ModelSubasset | undefined {
	switch (kind) {
	case "mesh": return info.parts[index] ? { kind, index, data: info.parts[index] } : undefined;
	case "material": return info.materials[index] ? { kind, index, data: info.materials[index] } : undefined;
	case "texture": return info.textures[index] ? { kind, index, data: info.textures[index] } : undefined;
	case "clip": return info.clips[index] ? { kind, index, data: info.clips[index] } : undefined;
	}
}

export function modelSubassetName(asset: ModelSubasset) {
	const names = { mesh: "modelMeshName", material: "modelMaterialName", texture: "modelTextureName", clip: "unnamedAnimationClip" } as const;
	return asset.data.name || t(names[asset.kind], { index: asset.index + 1 });
}

export function modelSubassetKey(path: string, asset: ModelSubassetId) {
	return `@model/${path}/${asset.kind}/${asset.index}`;
}

export type ModelInfo = {
	kind: "model";
	nodes: Record<string, ModelNode>;
	roots: number[];
	clips: ClipPart[];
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
	const { parts, materials, textures } = value;
	if (!Array.isArray(parts) || parts.length !== value.meshes || !Array.isArray(materials) || !Array.isArray(textures)) return;
	if (parts.some(part => !isRecord(part) || typeof part.name !== "string" ||
		!index(part.vertices) || !index(part.triangles) || !index(part.subMeshes) || typeof part.skinned !== "boolean" ||
		!Array.isArray(part.materials) || part.materials.length !== part.subMeshes ||
		part.materials.some(slot => slot !== -1 && (!index(slot) || slot >= materials.length)))) return;
	if (materials.some(material => !isRecord(material) || typeof material.name !== "string" ||
		!Array.isArray(material.baseColor) || material.baseColor.length !== 4 ||
		!material.baseColor.every(component => typeof component === "number" && Number.isFinite(component)) ||
		!index(material.alphaMode) || material.alphaMode > 2 || typeof material.doubleSided !== "boolean" ||
		(material.texture !== undefined && (!index(material.texture) || material.texture >= textures.length)))) return;
	if (textures.some(texture => !isRecord(texture) || typeof texture.name !== "string" ||
		!index(texture.width) || !texture.width || !index(texture.height) || !texture.height)) return;
	const nodes = value.nodes;
	const hasNode = (id: number) => Object.hasOwn(nodes, id);
	for (const node of Object.values(nodes)) {
		if (!isRecord(node) || typeof node.name !== "string" || !Array.isArray(node.matrix) || node.matrix.length !== 16 ||
			!node.matrix.every(value => typeof value === "number" && Number.isFinite(value)) ||
			!indices(node.children) || !node.children.every(hasNode) ||
			(node.part !== undefined && (!index(node.part) || node.part >= value.meshes)) ||
			(node.joints !== undefined && (!indices(node.joints) || !node.joints.every(hasNode)))) return;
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

export function readModelArtifact(artifact: string) {
	const data = ModelAsset.info(artifact);
	return data ? readModelInfo(JSON.parse(data)) : undefined;
}

export function modelMaterials(artifact: string, info: ModelInfo, part: number,
	cache: Map<number, StandardMaterial | undefined>) {
	return (info.parts[part]?.materials ?? []).map(index => {
		if (index < 0) return undefined;
		if (!cache.has(index)) cache.set(index, ModelAsset.loadMaterial(artifact, index));
		return cache.get(index);
	});
}
