import { isRecord } from "../assets/files";
import { isAssetReference, type AssetReference } from "../assets/reference";
import type { ScriptFieldValue } from "./references";

export type ScriptValue = string | number | boolean | number[];

export interface ScriptType {
	script: AssetReference;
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
	exportName: string;
	label: string;
	properties: ScriptProperty[];
}

export interface ScriptInfo {
	kind: "script";
	component?: ScriptComponent;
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
	if (!isRecord(value) || value.kind !== "script") return;
	let component: ScriptComponent | undefined;
	if (value.component !== undefined) {
		const definition = value.component;
		if (!isRecord(definition) || typeof definition.exportName !== "string" || !definition.exportName ||
			typeof definition.label !== "string" || !definition.label.trim() || !Array.isArray(definition.properties)) return;
		const properties: ScriptProperty[] = [];
		const names = new Set<string>();
		for (const field of definition.properties) {
			if (!isRecord(field) || typeof field.name !== "string" || !field.name || names.has(field.name) ||
				typeof field.label !== "string" || !field.label.trim() || typeof field.type !== "string" || !field.type ||
				(field.kind !== "value" && field.kind !== "native" && field.kind !== "script") ||
				(field.description !== undefined && typeof field.description !== "string") ||
				(field.readOnly !== undefined && typeof field.readOnly !== "boolean") ||
				[field.min, field.max, field.step].some(value => value !== undefined && !finite(value))) return;
			if (field.kind === "value" && (!isValueType(field.type) ||
				(field.default !== undefined && !matchesScriptValue(field.type, field.default)))) return;
			if (field.kind === "script" && (!isRecord(field.scriptType) ||
				!isAssetReference(field.scriptType.script))) return;
			names.add(field.name);
			properties.push(field as unknown as ScriptProperty);
		}
		component = { exportName: definition.exportName, label: definition.label, properties };
	}
	return { kind: "script", component };
}
