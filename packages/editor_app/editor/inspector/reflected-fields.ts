import { propertyLabels as audioLabels } from "../../../audio/editor/text";
import { propertyLabels } from "../../../core/editor/text";
import { propertyLabels as particleLabels } from "../../../particles/editor/text";
import { text as navigation } from "../../../navigation/editor/text";
import { t, type Message } from "../i18n";
import { text } from "../text";

export interface ReflectedField {
	name: string;
	type: string;
	meta: (key: string) => string;
	owner: string;
	options?: { name: string; value: number }[];
	resource?: string;
	sceneObject?: string;
	collection?: boolean;
	range?: readonly [number, number];
	step?: number;
}

function baseClass(type: NB3DClassInfo) {
	return type.superName ? NB3DRegistry.find(type.superName) : undefined;
}

export function assignable(type: NB3DClassInfo | undefined, base: string) {
	for (let current = type; current; current = baseClass(current)) {
		if (current.name === base || current.superName === base) return true;
	}
	return false;
}

export function reflectedFields(type: string, include: (meta: ReflectedField["meta"]) => boolean) {
	const fields: ReflectedField[] = [];
	const names = new Set<string>();
	for (let current = NB3DRegistry.find(type); current; current = baseClass(current)) {
		for (let index = 0; index < current.propertyCount; index++) {
			const name = current.propertyName(index);
			if (names.has(name)) continue;
			names.add(name);
			const owner = current;
			const meta = (key: string) => owner.propertyMeta(index, key);
			if (!include(meta)) continue;
			const type = current.propertyType(index);
			const typeClass = current.propertyTypeClass(index);
			const enumNames = NB3DRegistry.enumNames(type);
			const enumValues = enumNames.length ? NB3DRegistry.enumValues(type) : [];
			const limits = meta("Range").split(",").map(value => value.trim());
			const [min, max] = limits.map(Number);
			const step = Number(meta("Step"));
			fields.push({
				name, type, meta, owner: current.name,
				options: enumNames.length ? enumNames.map((name, i) => ({ name, value: enumValues[i] })) : undefined,
				resource: assignable(typeClass, "Resource") ? typeClass?.name : undefined,
				sceneObject: assignable(typeClass, "Node") || assignable(typeClass, "Component") ? typeClass?.name : undefined,
				collection: type.startsWith("std::vector<"),
				range: limits.length === 2 && limits.every(Boolean) && Number.isFinite(min) &&
					Number.isFinite(max) && min <= max ? [min, max] : undefined,
				step: Number.isFinite(step) && step > 0 ? step : undefined,
			});
		}
	}
	return fields;
}

const labels: Readonly<Partial<Record<string, Message>>> = {
	"NavMeshSurface.navMeshData": navigation.navMeshData,
	"NavMeshSurface.agentRadius": navigation.agentRadius,
	"NavMeshSurface.agentHeight": navigation.agentHeight,
	"NavMeshSurface.agentClimb": navigation.agentClimb,
	"NavMeshSurface.agentSlope": navigation.agentSlope,
	"NavMeshSurface.voxelSize": navigation.voxelSize,
	"NavMeshSurface.tiled": navigation.tiled,
	"NavMeshSurface.tileSize": navigation.tileSize,
	...propertyLabels,
	...audioLabels,
	...particleLabels,
	"AudioClip": text.audioClip,
	"Node.position": text.position,
	"Node.euler": text.rotation,
	"Node.scale": text.scale,
	"AudioSource.volume": text.sourceVolume,
	"AudioSource.loop": text.loop,
	"AudioSource.clip": text.audioClip,
};

export function reflectedLabel(name: string, fallback = name) {
	const key = labels[name];
	return key ? t(key) : fallback;
}

export function matches(condition: string, fields: readonly ReflectedField[], read: (name: string) => unknown) {
	const [name, expected] = condition.split("=");
	const option = fields.find(field => field.name === name)?.options?.find(option => option.name === expected);
	return option ? read(name) === option.value : String(read(name)) === expected;
}

export function propertyLabel(type: string, field: ReflectedField) {
	const key = labels[type + "." + field.name] ?? labels[field.owner + "." + field.name];
	return key ? t(key) : field.name;
}
