import { newComponentId, type ComponentUid, type PrefabLink } from "./prefab";
import type { NativeAsset } from "../assets/native-assets";
import { sceneComponentExtensions } from "./component-extensions";
import type { ResourceResult } from "../assets/importers";
import { SceneEnvironment } from "./render-settings";
import type { DocumentKind, NodeUid } from "./scene-document";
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
	scriptDefinition?(reference: AssetReference): ScriptComponent | undefined;
	sourceReference(path: string): AssetReference | undefined;
	textureReference(path: string): AssetReference | undefined;
	textureArtifact(reference: AssetReference): string | undefined;
	loadResource(reference: AssetReference, type: string): ResourceResult;
}

export type AssetProperty = AssetReference | null | (AssetReference | null)[];

export function isAssetProperty(value: unknown, collection?: boolean): value is AssetProperty {
	const valid = (item: unknown) => item === null || isAssetReference(item);
	return collection ? Array.isArray(value) && value.every(valid) : valid(value);
}

type NodeReferences = {
	assets: Map<number, Map<string, AssetProperty>>;
	scripts: ScriptAttachment[];
};

export class SceneReferences {
	readonly environment?: SceneEnvironment;

	constructor(kind: DocumentKind = "prefab") {
		if (kind === "scene") this.environment = new SceneEnvironment();
	}

	readonly edits = new Map<AssetReference, { hash: string; read(): NativeAsset }>();
	readonly documentIds = new Map<number, NodeUid>();
	readonly links: PrefabLink[] = [];
	readonly instanceRoots = new Map<NodeUid, PrefabLink>();
	readonly owners = new Map<NodeUid, PrefabLink>();
	readonly dependencies = new Map<AssetReference, string>();
	readonly componentIds = new Map<number, ComponentUid[]>();
	readonly scriptIds = new Map<ScriptAttachment, ComponentUid>();

	componentId(node: Node, index: number) {
		let ids = this.componentIds.get(node.id());
		if (!ids) this.componentIds.set(node.id(), ids = []);
		return ids[index] ??= newComponentId();
	}

	scriptId(script: ScriptAttachment) {
		const id = this.scriptIds.get(script) ?? newComponentId();
		this.scriptIds.set(script, id);
		return id;
	}

	private readonly entries = new Map<number, NodeReferences>();

	private entry(node: Node) {
		const id = node.id();
		let entry = this.entries.get(id);
		if (!entry) this.entries.set(id, entry = {
			assets: new Map(), scripts: [],
		});
		return entry;
	}

	setAsset(node: Node, index: number, name: string, value: AssetProperty) {
		const components = this.entry(node).assets;
		let properties = components.get(index);
		if (!properties) components.set(index, properties = new Map());
		properties.set(name, value);
	}

	asset(node: Node, index: number, name: string) {
		return this.entries.get(node.id())?.assets.get(index)?.get(name);
	}

	assetProperty(node: Node, index: number, field: ReflectedField, value: unknown,
		sourceReference: SceneAssets["sourceReference"], showSlots = false): AssetProperty | undefined {
		const stored = this.asset(node, index, field.name);
		const reference = (resource: unknown) => {
			if (!(resource instanceof Resource)) return null;
			const path = resource.assetPath();
			return isAssetReference(path) ? path : path ? sourceReference(path) ?? null : null;
		};
		if (!field.collection) return stored === undefined ? reference(value) ?? undefined : stored;
		const slots = Array.isArray(value) ? value : [];
		const saved = Array.isArray(stored) ? stored : slots.map(reference);
		if (showSlots) return Array.from({ length: Math.max(saved.length, slots.length) }, (_, i) => saved[i] ?? null);
		return stored === undefined && !saved.some(Boolean) ? undefined : saved;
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
		this.scriptIds.delete(attachment);
		return true;
	}

	scriptFields(root: Node, attachment: ScriptAttachment, definition: ScriptComponent,
		scriptInstance?: (attachment: ScriptAttachment) => object | undefined) {
		return resolveScriptFields(root, definition, attachment.values, scriptInstance);
	}

	registerInstances(links: PrefabLink[]) {
		this.links.push(...links);
		const visit = (item: PrefabLink) => {
			this.instanceRoots.set(item.instance.id, item);
			item.nested.forEach(visit);
		};
		for (const link of links) {
			visit(link);
			for (const object of link.base.values()) if (!("node" in object)) this.owners.set(object.id, link);
		}
	}

	owner(node: Node) {
		const id = this.documentIds.get(node.id());
		return id && this.owners.get(id);
	}

	absorb(other: SceneReferences) {
		this.registerInstances(other.links);
		for (const [source, hash] of other.dependencies) this.dependencies.set(source, hash);
		for (const [id, uid] of other.documentIds) this.documentIds.set(id, uid);
		for (const [id, ids] of other.componentIds) this.componentIds.set(id, ids);
		for (const [script, id] of other.scriptIds) this.scriptIds.set(script, id);
		for (const [id, entry] of other.entries) this.entries.set(id, entry);
	}

	apply(root: Node, assets: SceneAssets) {
		const issues: ResourceIssue[] = [];
		const deferred: (() => void)[] = [];
		const extensions = new Map([...sceneComponentExtensions()].map(([type, extension]) =>
			[type, extension.apply?.({ assets, resources: this, issues, defer: callback => deferred.push(callback) })] as const));
		const loaded = new Map<string, ResourceResult>();
		const propertiesByType = new Map<string, ReflectedField[]>();
		const applyAssets = (node: Node, index: number, type: string) => {
			let fields = propertiesByType.get(type);
			if (!fields) propertiesByType.set(type, fields = reflectedFields(type, () => true).filter(field => field.resource));
			const component = fields.length && node.component(index);
			if (!component) return;
			for (const field of fields) {
				const saved = this.asset(node, index, field.name);
				const reference = saved === undefined
					? this.assetProperty(node, index, field, Reflect.get(component, field.name), assets.sourceReference)
					: saved;
				if (reference === undefined) continue;
				if (saved === undefined) this.setAsset(node, index, field.name, reference);
				const load = (value: AssetReference | null) => {
					if (!value) return;
					const type = field.resource!;
					const key = JSON.stringify([value, type]);
					let result = loaded.get(key);
					if (!result) loaded.set(key, result = assets.loadResource(value, type));
					const message = result.error ?? (result.value ? undefined : t(text.missing) + " " + value);
					if (message) issues.push({ node, message });
					return result.value;
				};
				const value = Array.isArray(reference) ? reference.map(load) : load(reference);
				const written = Reflect.set(component, field.name, value);
				const rejected = value instanceof Resource && !(Reflect.get(component, field.name) instanceof Resource);
				if (!written || rejected) issues.push({ node, message: t(text.resourceAssignmentFailed, { property: field.name }) });
			}
		};
		const liveNodes = new Set<number>();
		const visit = (node: Node) => {
			liveNodes.add(node.id());
			if (this.links.length) {
				const id = this.documentIds.get(node.id());
				const link = id && this.instanceRoots.get(id);
				if (link && this.dependencies.get(link.instance.source) === "")
					issues.push({ node, message: t(text.missingPrefab) + " " + link.instance.source });
			}
			for (let index = 0; index < node.componentCount(); index++) {
				const type = node.componentType(index);
				applyAssets(node, index, type);
				extensions.get(type)?.(node, index);
			}
			for (let i = 0; i < node.childCount(); i++) {
				const child = node.child(i);
				if (child?.editorVisible()) visit(child);
			}
		};
		this.environment?.apply(root, assets, issues);
		visit(root);
		for (const resolve of deferred) resolve();
		for (const [id, entry] of this.entries) if (!liveNodes.has(id)) {
			for (const script of entry.scripts) this.scriptIds.delete(script);
			this.entries.delete(id);
		}
		for (const id of this.documentIds.keys()) if (!liveNodes.has(id)) {
			this.documentIds.delete(id);
			this.componentIds.delete(id);
		}
		if (this.links.length) {
			const liveIds = new Set(this.documentIds.values());
			const kept = this.links.filter(link => liveIds.has(link.instance.id));
			if (kept.length !== this.links.length) {
				this.links.length = 0;
				this.instanceRoots.clear();
				this.owners.clear();
				this.registerInstances(kept);
				const sources = new Set([...this.instanceRoots.values()].map(link => link.instance.source));
				for (const key of this.dependencies.keys()) if (!sources.has(key)) this.dependencies.delete(key);
			}
		}
		return issues;
	}
}
