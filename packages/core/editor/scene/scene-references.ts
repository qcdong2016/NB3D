import type { NodeUid } from "./scene-document";
import { t } from "../i18n";
import { isAssetReference, type AssetReference } from "../assets/reference";
import { resolveScriptFields } from "../scripts/references";
import type { ScriptAttachment, ScriptComponent } from "../scripts/schema";

export interface ResourceIssue {
	node: Node;
	message: string;
}

export interface SceneAssets {
	scriptDefinition?(reference: AssetReference, component: string): ScriptComponent | undefined;
	sourcePath(reference: AssetReference): string;
	sourceReference(path: string): AssetReference | undefined;
	loadMesh(reference: AssetReference): Mesh | undefined;
	loadMaterial(reference: AssetReference): { value?: StandardMaterial; error?: string };
	textureReference(path: string): AssetReference | undefined;
	textureArtifact(reference: AssetReference): string | undefined;
	audioArtifact(reference: AssetReference): string | undefined;
}

type NodeReferences = {
	renderers: Map<number, RendererReferences>;
	terrainTextures: Map<number, AssetReference>;
	audioClips: Map<number, AssetReference>;
	animationClips: Map<number, AssetReference>;
	scripts: ScriptAttachment[];
};

type RendererReferences = {
	mesh?: AssetReference | null;
	materials: (AssetReference | null)[];
};

export function meshDrawable(node: Node, index: number) {
	switch (node.componentType(index)) {
	case "InstancedMeshDrawable": return node.component(index) as InstancedMeshDrawable;
	case "SkinMeshDrawable": return node.component(index) as SkinMeshDrawable;
	}
}

export function currentMesh(drawable: InstancedMeshDrawable | SkinMeshDrawable | undefined) {
	const mesh = drawable?.mesh;
	return typeof mesh === "function" ? mesh.call(drawable) : mesh;
}

export class SceneReferences {
	readonly documentIds = new Map<number, NodeUid>();
	private readonly entries = new Map<number, NodeReferences>();

	private entry(node: Node) {
		const id = node.id();
		let entry = this.entries.get(id);
		if (!entry) this.entries.set(id, entry = { renderers: new Map(), terrainTextures: new Map(),
			audioClips: new Map(), animationClips: new Map(), scripts: [] });
		return entry;
	}

	private renderer(node: Node, index: number) {
		const renderers = this.entry(node).renderers;
		let value = renderers.get(index);
		if (!value) renderers.set(index, value = { materials: [] });
		return value;
	}

	setMesh(node: Node, index: number, reference: AssetReference | null) {
		this.renderer(node, index).mesh = reference;
	}

	mesh(node: Node, index: number) {
		const stored = this.entries.get(node.id())?.renderers.get(index)?.mesh;
		if (stored !== undefined) return stored;
		const path = currentMesh(meshDrawable(node, index))?.assetPath();
		return isAssetReference(path) ? path : undefined;
	}

	setMaterialSlots(node: Node, index: number, materials: (AssetReference | null)[]) {
		const renderer = this.renderer(node, index);
		renderer.materials = materials;
	}

	materialSlots(node: Node, index: number) {
		return this.entries.get(node.id())?.renderers.get(index)?.materials ?? [];
	}

	setMaterial(node: Node, index: number, slot: number, reference: AssetReference | null) {
		const renderer = this.renderer(node, index);
		while (renderer.materials.length <= slot) renderer.materials.push(null);
		renderer.materials[slot] = reference;
	}

	setTerrainTexture(node: Node, layer: number, reference: AssetReference) {
		this.entry(node).terrainTextures.set(layer, reference);
	}

	terrainTexture(node: Node, layer: number) {
		return this.entries.get(node.id())?.terrainTextures.get(layer);
	}

	setAudioClip(node: Node, index: number, reference: AssetReference | null) {
		const clips = this.entry(node).audioClips;
		if (reference) clips.set(index, reference);
		else clips.delete(index);
	}

	audioClip(node: Node, index: number) {
		return this.entries.get(node.id())?.audioClips.get(index);
	}

	setAnimationClip(node: Node, index: number, reference: AssetReference) {
		this.entry(node).animationClips.set(index, reference);
	}

	animationClip(node: Node, index: number) {
		return this.entries.get(node.id())?.animationClips.get(index);
	}

	scripts(node: Node): readonly ScriptAttachment[] {
		return this.entries.get(node.id())?.scripts ?? [];
	}

	addScript(node: Node, attachment: ScriptAttachment) {
		this.entry(node).scripts.push(attachment);
	}

	removeScript(node: Node, attachment: ScriptAttachment) {
		const scripts = this.entries.get(node.id())?.scripts;
		if (!scripts) return false;
		const index = scripts.indexOf(attachment);
		if (index < 0) return false;
		scripts.splice(index, 1);
		return true;
	}

	scriptFields(root: Node, attachment: ScriptAttachment, definition: ScriptComponent,
		scriptInstance?: (attachment: ScriptAttachment) => object | undefined) {
		return resolveScriptFields(root, definition, attachment.values, scriptInstance);
	}

	absorb(other: SceneReferences) {
		// The instance retains object references and receives new document UIDs on save.
		for (const [id, entry] of other.entries) this.entries.set(id, entry);
	}

	apply(root: Node, assets: SceneAssets) {
		const issues: ResourceIssue[] = [];
		const materials = new Map<AssetReference, ReturnType<SceneAssets["loadMaterial"]>>();
		const meshes = new Map<AssetReference, Mesh | undefined>();
		const clips = new Map<string, AudioClip | undefined>();
		const liveNodes = new Set<number>();
		const visit = (node: Node) => {
			liveNodes.add(node.id());
			for (let index = 0; index < node.componentCount(); index++) {
				if (node.componentType(index) === "AnimationPlayer") {
					const reference = this.animationClip(node, index);
					if (!reference) continue;
					const player = node.component(index) as AnimationPlayer;
					const path = assets.sourcePath(reference);
					if (!path || (path !== player.clipPath() && !player.load(path))) {
						player.clearClip();
						issues.push({ node, message: t("couldNotLoadAnimation") + " " + reference });
					}
					continue;
				}
				if (node.componentType(index) === "AudioSource") {
					const source = node.component(index) as AudioSource;
					const reference = this.audioClip(node, index);
					const artifact = reference && assets.audioArtifact(reference);
					if ((artifact || "") !== source.clipPath()) {
						if (artifact && !clips.has(artifact)) clips.set(artifact, AudioClip.load(artifact, false));
						source.setClip(artifact ? clips.get(artifact) : undefined);
					}
					if (reference && !source.clipPath()) issues.push({ node, message: t("couldNotLoadAudio") + " " + reference });
					continue;
				}
				if (node.componentType(index) === "Terrain") {
					const terrain = node.component(index) as Terrain;
					for (let slot = 0; slot < 4; slot++) {
						const layer = terrain.layer(slot);
						if (!layer) continue;
						const path = layer.texture();
						const texture = this.terrainTexture(node, slot) ?? (path ? assets.textureReference(path) : undefined);
						if (!texture) continue;
						this.setTerrainTexture(node, slot, texture);
						const artifact = assets.textureArtifact(texture);
						const applied = path === (artifact ?? "") || layer.configure(layer.tint(), artifact ?? "", layer.repeat());
						if (!artifact || !applied) {
							if (!applied) layer.configure(layer.tint(), "", layer.repeat());
							issues.push({ node, message: t("couldNotLoadTerrainTexture") + " " + texture });
						}
					}
					continue;
				}
				const drawable = meshDrawable(node, index);
				if (!drawable) continue;
				const renderer = this.renderer(node, index);
				const reference = this.mesh(node, index);
				let loaded: Mesh | undefined;
				if (reference) {
					renderer.mesh = reference;
					if (!meshes.has(reference)) meshes.set(reference, assets.loadMesh(reference));
					loaded = meshes.get(reference);
					if (loaded?.skinned() !== (node.componentType(index) === "SkinMeshDrawable")) loaded = undefined;
					if (!loaded) issues.push({ node, message: t("couldNotLoadMesh") + " " + reference });
				}
				drawable.setMesh(loaded);

				const count = loaded?.subMeshCount() ?? 0;
				drawable.clearMaterials();
				for (let slot = 0; slot < renderer.materials.length; ++slot) {
					const material = renderer.materials[slot];
					if (!material) continue;
					if (!materials.has(material)) materials.set(material, assets.loadMaterial(material));
					const result = materials.get(material)!;
					if (slot < count && result.value) drawable.setMaterial(slot, result.value);
					if (result.error) issues.push({ node, message: t("materialSlots") + " " + (slot + 1) + " · " + result.error });
				}

			}
			for (let i = 0; i < node.childCount(); i++) {
				const child = node.child(i);
				if (child?.editorVisible()) visit(child);
			}
		};
		visit(root);
		for (const id of this.entries.keys()) if (!liveNodes.has(id)) this.entries.delete(id);
		for (const id of this.documentIds.keys()) if (!liveNodes.has(id)) this.documentIds.delete(id);
		return issues;
	}
}
