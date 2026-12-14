import { sceneComponentExtensions } from "./component-extensions";
import { modelMaterials, readModelArtifact } from "../assets/model-info";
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
	loadMesh(reference: AssetReference, part?: number): Mesh | undefined;
	modelArtifact(reference: AssetReference): string | undefined;
	loadMaterial(reference: AssetReference): { value?: StandardMaterial; error?: string };
	textureReference(path: string): AssetReference | undefined;
	textureArtifact(reference: AssetReference): string | undefined;
	audioArtifact(reference: AssetReference): string | undefined;
}

type NodeReferences = {
	renderers: Map<number, RendererReferences>;
	componentAssets: Map<string, Map<number, AssetReference>>;
	animationClips: Map<number, { reference: AssetReference; clip?: number }>;
	scripts: ScriptAttachment[];
};

type RendererReferences = {
	mesh?: AssetReference | null;
	part?: number;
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
		if (!entry) this.entries.set(id, entry = { renderers: new Map(), componentAssets: new Map(), animationClips: new Map(), scripts: [] });
		return entry;
	}

	private renderer(node: Node, index: number) {
		const renderers = this.entry(node).renderers;
		let value = renderers.get(index);
		if (!value) renderers.set(index, value = { materials: [] });
		return value;
	}

	setMesh(node: Node, index: number, reference: AssetReference | null, part?: number) {
		const renderer = this.renderer(node, index);
		renderer.mesh = reference;
		renderer.part = part;
	}

	meshPart(node: Node, index: number) {
		return this.entries.get(node.id())?.renderers.get(index)?.part;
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

	setComponentAsset(node: Node, key: string, slot: number, reference: AssetReference | null) {
		const assets = this.entry(node).componentAssets;
		let slots = assets.get(key);
		if (!slots) assets.set(key, slots = new Map());
		if (reference) slots.set(slot, reference);
		else slots.delete(slot);
	}

	componentAsset(node: Node, key: string, slot: number) {
		return this.entries.get(node.id())?.componentAssets.get(key)?.get(slot);
	}

	setAnimationClip(node: Node, index: number, reference: AssetReference, clip?: number) {
		this.entry(node).animationClips.set(index, { reference, clip });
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
		const meshes = new Map<string, Mesh | undefined>();
		const animations = new Map<string, AnimationClip | undefined>();
		const models = new Map<string, {
			info: ReturnType<typeof readModelArtifact>;
			materials: Map<number, StandardMaterial | undefined>;
		}>();
		const extensions = new Map([...sceneComponentExtensions()].map(([type, extension]) =>
			[type, extension.apply?.({ assets, resources: this, issues })] as const));
		const liveNodes = new Set<number>();
		const visit = (node: Node) => {
			liveNodes.add(node.id());
			for (let index = 0; index < node.componentCount(); index++) {
				if (node.componentType(index) === "AnimationPlayer") {
					const saved = this.animationClip(node, index);
					if (!saved) continue;
					const player = node.component(index) as AnimationPlayer;
					const { reference, clip } = saved;
					if (clip !== undefined) {
						const artifact = assets.modelArtifact(reference);
						const key = artifact && `${artifact}#${clip}`;
						if (key && key !== player.clipPath()) {
							if (!animations.has(key)) animations.set(key, ModelAsset.loadClip(artifact, clip));
							player.setClip(animations.get(key));
						}
						if (!key) player.clearClip();
					} else {
						const path = assets.sourcePath(reference);
						if (!path || (path !== player.clipPath() && !player.load(path))) player.clearClip();
					}
					if (!player.clipPath()) issues.push({ node, message: t("couldNotLoadAnimation") + " " + reference });
					continue;
				}
				extensions.get(node.componentType(index))?.(node, index);
				const drawable = meshDrawable(node, index);
				if (!drawable) continue;
				const renderer = this.renderer(node, index);
				const reference = this.mesh(node, index);
				let loaded: Mesh | undefined;
				if (reference) {
					renderer.mesh = reference;
					const key = JSON.stringify([reference, renderer.part]);
					if (!meshes.has(key)) meshes.set(key, assets.loadMesh(reference, renderer.part));
					loaded = meshes.get(key);
					if (loaded?.skinned() !== (node.componentType(index) === "SkinMeshDrawable")) loaded = undefined;
					if (!loaded) issues.push({ node, message: t("couldNotLoadMesh") + " " + reference });
				}
				drawable.setMesh(loaded);

				const count = loaded?.subMeshCount() ?? 0;
				drawable.clearMaterials();
				if (loaded && reference && renderer.part !== undefined) {
					const artifact = assets.modelArtifact(reference);
					if (artifact) {
						let model = models.get(artifact);
						if (!model) models.set(artifact, model = { info: readModelArtifact(artifact), materials: new Map() });
						if (model.info) modelMaterials(artifact, model.info, renderer.part, model.materials)
							.forEach((material, slot) => drawable.setMaterial(slot, material));
					}
				}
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
