import { isRecord } from "../assets/files";
import { isAssetReference, type AssetReference } from "../assets/reference";
import type { ScriptFieldValue } from "./references";

export type ScriptValue = string | number | boolean | number[];

export interface ScriptType {
	script: AssetReference;
	component: string;
}

export interface ScriptProperty {
	name: string;
	label: string;
	type: string;
	kind: "value" | "native" | "script";
	scriptType?: ScriptType;
	description?: string;
	readOnly?: boolean;
	min?: number;
	max?: number;
	step?: number;
	default?: ScriptValue;
}

export interface ScriptComponent {
	uuid: string;
	id: string;
	exportName: string;
	label: string;
	properties: ScriptProperty[];
}

export interface ScriptInfo {
	kind: "script";
	components: ScriptComponent[];
}

export interface ScriptAttachment extends ScriptType {
	values: Record<string, ScriptFieldValue>;
}

export const vectorLengths: Readonly<Partial<Record<string, number>>> = { Vector2: 2, Vector3: 3, Vector4: 4, Color: 4 };

export function isValueType(type: string) {
	return type === "string" || type === "boolean" || type === "number" || Object.hasOwn(vectorLengths, type);
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

export function isScriptValue(value: unknown): value is ScriptValue {
	return typeof value === "string" || typeof value === "boolean" || finite(value) ||
		(Array.isArray(value) && value.length >= 2 && value.length <= 4 && value.every(finite));
}

export function matchesScriptValue(type: string, value: unknown): value is ScriptValue {
	if (!isScriptValue(value)) return false;
	return Array.isArray(value) ? vectorLengths[type] === value.length : typeof value === type;
}

export function equalScriptValues(left: ScriptFieldValue | undefined, right: ScriptFieldValue | undefined) {
	if (left === right) return true;
	return Array.isArray(left) && Array.isArray(right) && left.length === right.length &&
		left.every((value, index) => value === right[index]);
}

export function readScriptInfo(value: unknown): ScriptInfo | undefined {
	if (!isRecord(value) || value.kind !== "script" || !Array.isArray(value.components)) return;
	const components: ScriptComponent[] = [];
	const ids = new Set<string>();
	for (const component of value.components) {
		if (!isRecord(component) || typeof component.uuid !== "string" ||
			!/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(component.uuid) ||
			typeof component.id !== "string" || !component.id.trim() ||
			typeof component.exportName !== "string" || !component.exportName ||
			ids.has(component.id) || typeof component.label !== "string" || !component.label.trim() ||
			!Array.isArray(component.properties)) return;
		const properties: ScriptProperty[] = [];
		const names = new Set<string>();
		for (const field of component.properties) {
			if (!isRecord(field) || typeof field.name !== "string" || !field.name || names.has(field.name) ||
				typeof field.label !== "string" || !field.label.trim() || typeof field.type !== "string" || !field.type ||
				(field.kind !== "value" && field.kind !== "native" && field.kind !== "script") ||
				(field.description !== undefined && typeof field.description !== "string") ||
				(field.readOnly !== undefined && typeof field.readOnly !== "boolean") ||
				[field.min, field.max, field.step].some(value => value !== undefined && !finite(value))) return;
			if (field.kind === "value" && (!isValueType(field.type) ||
				(field.default !== undefined && !matchesScriptValue(field.type, field.default)))) return;
			if (field.kind === "script" && (!isRecord(field.scriptType) ||
				!isAssetReference(field.scriptType.script) || typeof field.scriptType.component !== "string")) return;
			names.add(field.name);
			properties.push(field as unknown as ScriptProperty);
		}
		ids.add(component.id);
		components.push({ uuid: component.uuid, id: component.id, exportName: component.exportName, label: component.label, properties });
	}
	return { kind: "script", components };
}
