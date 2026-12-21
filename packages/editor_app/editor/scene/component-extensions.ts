import type { ReflectedField } from "../inspector/reflected-fields";
import type { NodeUid } from "./scene-document";
import type { ResourceIssue, SceneAssets, SceneReferences } from "./scene-references";

type ComponentState = Record<string, unknown>;

export interface ComponentExtension {
	single?: boolean;
	validateProperties?(component: Component, properties: Readonly<ComponentState>, fields: readonly ReflectedField[]): void;
	added?(node: Node, component: Component): void;
	save?(node: Node, index: number, component: Component, context: {
		assets: SceneAssets;
		resources: SceneReferences;
		reference(node: Node | undefined): NodeUid | null;
	}): ComponentState | undefined;
	restore?(context: {
		resources: SceneReferences;
		findNode(value: unknown): Node;
		defer(callback: () => void): void;
	}): (node: Node, index: number, component: Component, state: ComponentState | undefined) => void;
	apply?(context: {
		assets: SceneAssets;
		resources: SceneReferences;
		issues: ResourceIssue[];
		defer(callback: () => void): void;
	}): (node: Node, index: number) => void;
}

const extensions = new Map<string, ComponentExtension>();

export function registerSceneComponent(type: string, extension: ComponentExtension) {
	extensions.set(type, extension);
}

export function sceneComponentExtensions(): ReadonlyMap<string, ComponentExtension> {
	return extensions;
}
