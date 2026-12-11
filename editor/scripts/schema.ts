import type { AssetReference } from "../assets/reference";
import { isRecord } from "../assets/files";

export type ScriptValue = string | number | boolean;

export interface ScriptProperty {
	name: string;
	label: string;
	default: ScriptValue;
}

export interface ScriptComponent {
	uuid: string;
	id: string;
	label: string;
	properties: ScriptProperty[];
}

export interface ScriptInfo {
	kind: "script";
	components: ScriptComponent[];
}

export interface ScriptAttachment {
	script: AssetReference;
	component: string;
	values: Record<string, ScriptValue>;
}

export function isScriptValue(value: unknown): value is ScriptValue {
	return typeof value === "string" || typeof value === "boolean" ||
		(typeof value === "number" && Number.isFinite(value));
}

export function readScriptInfo(value: unknown): ScriptInfo | undefined {
	if (!isRecord(value) || value.kind !== "script" || !Array.isArray(value.components)) return;
	const components: ScriptComponent[] = [];
	const ids = new Set<string>();
	for (const component of value.components) {
		if (!isRecord(component) || typeof component.uuid !== "string" ||
			!/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(component.uuid) ||
			typeof component.id !== "string" || !component.id.trim() ||
			ids.has(component.id) || typeof component.label !== "string" || !component.label.trim() ||
			!Array.isArray(component.properties)) return;
		const properties: ScriptProperty[] = [];
		const names = new Set<string>();
		for (const field of component.properties) {
			if (!isRecord(field) || typeof field.name !== "string" || !field.name || names.has(field.name) ||
				typeof field.label !== "string" || !field.label.trim() || !isScriptValue(field.default)) return;
			names.add(field.name);
			properties.push({ name: field.name, label: field.label, default: field.default });
		}
		ids.add(component.id);
		components.push({ uuid: component.uuid, id: component.id, label: component.label, properties });
	}
	return { kind: "script", components };
}
