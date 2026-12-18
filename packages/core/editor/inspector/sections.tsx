import type { JSX } from "solid-js";
import type { SceneReferences } from "../scene/scene-references";

export interface InspectorContext {
	node: Node;
	component: Component;
	type: string;
	index: number;
	resources: SceneReferences;
	onResourceEdit: () => void;
	onEdit: () => void;
}

export interface InspectorSectionProps extends InspectorContext {
	read: (name: string) => unknown;
	write: (name: string, value: unknown) => boolean;
}

type InspectorSection = (props: InspectorSectionProps) => JSX.Element;

interface Sections {
	before: InspectorSection[];
	after: InspectorSection[];
	handled: Set<string>;
}

const sections = new Map<string, Sections>();

// Sections that replace fields appear above the remaining reflected properties.
export function registerInspectorSection(type: string, section: InspectorSection, fields: readonly string[] = []) {
	let registered = sections.get(type);
	if (!registered) {
		registered = { before: [], after: [], handled: new Set() };
		sections.set(type, registered);
	}
	if (fields.length) {
		registered.before.push(section);
		for (const name of fields) registered.handled.add(name);
	} else registered.after.push(section);
}

export function inspectorSections(type: string) {
	return sections.get(type);
}
