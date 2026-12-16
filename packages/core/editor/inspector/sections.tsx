import type { JSX } from "solid-js";
import type { SceneReferences } from "../scene/scene-references";

export interface InspectorSectionProps {
	node: Node;
	component: Component;
	type: string;
	index: number;
	resources: SceneReferences;
	resourceRevision: number;
	onResourceEdit: () => void;
	onEdit: () => void;
}

type InspectorSection = (props: InspectorSectionProps) => JSX.Element;
const sections = new Map<string, InspectorSection[]>();
export function registerInspectorSection(type: string, section: InspectorSection) {
	const registered = sections.get(type) ?? [];
	registered.push(section);
	sections.set(type, registered);
}

export function inspectorSections(type: string): readonly InspectorSection[] {
	return sections.get(type) ?? [];
}
