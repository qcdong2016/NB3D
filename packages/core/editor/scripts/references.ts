import { assignable } from "../inspector/reflected-fields";
import { matchesScriptValue, type ScriptAttachment, type ScriptComponent, type ScriptType, type ScriptValue } from "./schema";

export interface ScriptReference {
	node: Node;
	component?: string;
	script?: ScriptAttachment;
	occurrence?: number;
}

export type ScriptFieldValue = ScriptValue | ScriptReference | null;

export function matchingComponents(node: Node, type: string) {
	const matches: ScriptReference[] = [];
	const instances = new Map<string, number>();
	for (let i = 0; i < node.componentCount(); i++) {
		const component = node.componentType(i);
		const occurrence = instances.get(component) ?? 0;
		instances.set(component, occurrence + 1);
		if (component === type || assignable(VibeRegistry.find(component), type))
			matches.push({ node, component, occurrence });
	}
	return matches;
}

export function nativeComponentReference(node: Node, index: number): ScriptReference | undefined {
	const component = node.componentType(index);
	if (!component) return;
	let occurrence = 0;
	for (let sibling = 0; sibling < index; sibling++)
		if (node.componentType(sibling) === component) occurrence++;
	return { node, component, occurrence };
}

export function referencedComponent(reference: ScriptReference) {
	let occurrence = reference.occurrence ?? 0;
	for (let i = 0; i < reference.node.componentCount(); i++) {
		if (reference.node.componentType(i) === reference.component && occurrence-- === 0)
			return reference.node.component(i);
	}
}

export function sameScriptType(left: ScriptType, right: ScriptType) {
	return left.script === right.script && left.component === right.component;
}

function runtimeValue(type: string, value: ScriptValue) {
	if (!Array.isArray(value)) return value;
	switch (type) {
	case "Vector2": return new Vector2(value[0], value[1]);
	case "Vector3": return new Vector3(value[0], value[1], value[2]);
	case "Vector4": return new Vector4(value[0], value[1], value[2], value[3]);
	case "Color": return new Color(value[0], value[1], value[2], value[3]);
	}
}

export function resolveScriptFields(root: Node, definition: ScriptComponent, values: Record<string, ScriptFieldValue>,
	scriptInstance?: (attachment: ScriptAttachment) => object | undefined) {
	const fields: [string, unknown][] = [];
	for (const field of definition.properties) {
		const value = Object.hasOwn(values, field.name) ? values[field.name] : undefined;
		if (field.kind === "value") {
			const current = matchesScriptValue(field.type, value) ? value : field.default;
			if (current !== undefined) fields.push([field.name, runtimeValue(field.type, current)]);
			continue;
		}
		let resolved: Node | Component | object | undefined;
		if (value && typeof value === "object" && !Array.isArray(value) && root.contains(value.node)) {
			if (field.kind === "script" && value.script && field.scriptType && sameScriptType(value.script, field.scriptType))
				resolved = scriptInstance?.(value.script);
			else if (field.kind === "native") {
				if (field.type === "Node" && !value.component && !value.script) resolved = value.node;
				else if (value.component && assignable(VibeRegistry.find(value.component), field.type))
					resolved = referencedComponent(value);
			}
		}
		fields.push([field.name, resolved ?? null]);
	}
	return Object.fromEntries(fields);
}
