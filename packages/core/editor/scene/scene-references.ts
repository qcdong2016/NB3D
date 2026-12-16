import { sceneComponentExtensions } from "./component-extensions";
import type { IndexedModelSubasset } from "../assets/model-info";
import type { NodeUid } from "./scene-document";
import { t } from "../i18n";
import { text } from "../text";
import { isAssetReference, type AssetReference } from "../assets/reference";
import { reflectedFields, type ReflectedField } from "../inspector/reflected-fields";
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
	loadMesh(reference: AssetReference, skinned: boolean): Mesh | undefined;
	modelArtifact(reference: AssetReference): string | undefined;
	modelSubasset(reference: AssetReference): IndexedModelSubasset | undefined;
	loadMaterial(reference: AssetReference): { value?: StandardMaterial; error?: string };
	textureReference(path: string): AssetReference | undefined;
	textureArtifact(reference: AssetReference): string | undefined;
	audioArtifact(reference: AssetReference): string | undefined;
	loadResource(reference: AssetReference, type: string): object | undefined;
}

export type NativeAssetProperty = AssetReference | null | (AssetReference | null)[];

export function sceneAssetField(field: ReflectedField) {
	if (!field.resource) return;
	if (field.owner === "MeshRenderer") {
		if (field.name === "mesh") return "mesh";
		if (field.name === "materials") return "materials";
	}
	if (field.name === "clip") {
		if (field.owner === "AudioSource") return "audioClip";
		if (field.owner === "AnimationPlayer") return "animationClip";
	}
	return "native";
}

type NodeReferences = {
	renderers: Map<number, RendererReferences>;
	componentAssets: Map<string, Map<number, AssetReference>>;
	animationClips: Map<number, AssetReference>;
	nativeAssets: Map<number, Map<string, NativeAssetProperty>>;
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
	return drawable?.mesh;
}

export class SceneReferences {
	readonly documentIds = new Map<number, NodeUid>();
	private readonly entries = new Map<number, NodeReferences>();

	private entry(node: Node) {
		const id = node.id();
		let entry = this.entries.get(id);
		if (!entry) this.entries.set(id, entry = {
			renderers: new Map(), componentAssets: new Map(), animationClips: new Map(), nativeAssets: new Map(), scripts: [],
		});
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

	setAnimationClip(node: Node, index: number, reference: AssetReference) {
		this.entry(node).animationClips.set(index, reference);
	}

	animationClip(node: Node, index: number) {
		return this.entries.get(node.id())?.animationClips.get(index);
	}

	setNativeAssetProperty(node: Node, index: number, name: string, value: NativeAssetProperty) {
		const components = this.entry(node).nativeAssets;
		let properties = components.get(index);
		if (!properties) components.set(index, properties = new Map());
		properties.set(name, value);
	}

	nativeAssetProperty(node: Node, index: number, name: string) {
		return this.entries.get(node.id())?.nativeAssets.get(index)?.get(name);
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
		const extensions = new Map([...sceneComponentExtensions()].map(([type, extension]) =>
			[type, extension.apply?.({ assets, resources: this, issues })] as const));
		const loadedProperties = new Map<string, object | undefined>();
		const propertiesByType = new Map<string, ReflectedField[]>();
		const applyNativeAssets = (node: Node, index: number, type: string) => {
			const saved = this.entries.get(node.id())?.nativeAssets.get(index);
			if (!saved?.size) return;
			const component = node.component(index);
			if (!component) return;
			let fields = propertiesByType.get(type);
			if (!fields) propertiesByType.set(type, fields = reflectedFields(type, () => true)
				.filter(field => sceneAssetField(field) === "native"));
			for (const field of fields) {
				const reference = saved.get(field.name);
				if (reference === undefined) continue;
				const load = (value: AssetReference | null) => {
					if (!value) return;
					const key = JSON.stringify([value, field.resource]);
					if (!loadedProperties.has(key)) loadedProperties.set(key, assets.loadResource(value, field.resource!));
					const result = loadedProperties.get(key);
					if (!result) issues.push({ node, message: t(text.missing) + " " + value });
					return result;
				};
				Reflect.set(component, field.name, Array.isArray(reference) ? reference.map(load) : load(reference));
			}
		};
		const liveNodes = new Set<number>();
		const visit = (node: Node) => {
			liveNodes.add(node.id());
			for (let index = 0; index < node.componentCount(); index++) {
				const type = node.componentType(index);
				applyNativeAssets(node, index, type);
				if (type === "AnimationPlayer") {
					const reference = this.animationClip(node, index);
					if (!reference) continue;
					const player = node.component(index) as AnimationPlayer;
					const clip = assets.modelSubasset(reference);
					if (clip?.kind === "clip") {
						const artifact = assets.modelArtifact(reference);
						const key = artifact && `${artifact}#${clip.index}`;
						if (key && key !== player.clipPath()) {
							if (!animations.has(key)) animations.set(key, ModelAsset.loadClip(artifact, clip.index));
							player.clip = animations.get(key);
						}
						if (!key) player.clearClip();
					} else {
						const path = assets.sourcePath(reference);
						if (!path || (path !== player.clipPath() && !player.load(path))) player.clearClip();
					}
					if (!player.clipPath()) issues.push({ node, message: t(text.couldNotLoadAnimation) + " " + reference });
					continue;
				}
				extensions.get(type)?.(node, index);
				const drawable = meshDrawable(node, index);
				if (!drawable) continue;
				const renderer = this.renderer(node, index);
				const reference = this.mesh(node, index);
				const skinned = type === "SkinMeshDrawable";
				if (skinned) {
					const skin = drawable as SkinMeshDrawable;
					const skeleton = this.componentAsset(node, "skeleton", index);
					const asset = skeleton && assets.modelSubasset(skeleton);
					const mesh = reference && assets.modelSubasset(reference);
					const compatible = skeleton && asset?.kind === "skeleton" && skin.jointCount() === asset.resource.jointCount() &&
						(!reference || (mesh?.kind === "mesh" && mesh.data.skeleton === asset.index &&
							assets.modelArtifact(skeleton) === assets.modelArtifact(reference)));
					skin.setSkeleton(compatible ? asset.resource : undefined);
					if (!compatible && (skeleton || reference)) {
						issues.push({ node, message: t(text.invalidSkeletonReference) + " " + (skeleton ?? reference) });
						skin.mesh = undefined;
						skin.materials = [];
						continue;
					}
				}
				let loaded: Mesh | undefined;
				if (reference) {
					renderer.mesh = reference;
					const key = JSON.stringify([reference, skinned]);
					if (!meshes.has(key)) meshes.set(key, assets.loadMesh(reference, skinned));
					loaded = meshes.get(key);
					if (loaded?.skinned() !== skinned) loaded = undefined;
					if (!loaded) issues.push({ node, message: t(text.couldNotLoadMesh) + " " + reference });
				}
				drawable.mesh = loaded;

				const count = loaded?.subMeshCount() ?? 0;
				const assignments = new Array<Material | undefined>(count).fill(undefined);
				for (let slot = 0; slot < renderer.materials.length; ++slot) {
					const material = renderer.materials[slot];
					if (!material) continue;
					if (!materials.has(material)) materials.set(material, assets.loadMaterial(material));
					const result = materials.get(material)!;
					if (slot < count && result.value) assignments[slot] = result.value;
					if (result.error) issues.push({ node, message: t(text.materialSlots) + " " + (slot + 1) + " · " + result.error });
				}
				drawable.materials = assignments;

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
