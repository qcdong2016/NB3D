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

function baseClass(type: VibeClassInfo) {
	return type.superName ? VibeRegistry.find(type.superName) : undefined;
}

export function assignable(type: VibeClassInfo | undefined, base: string) {
	for (let current = type; current; current = baseClass(current)) {
		if (current.name === base || current.superName === base) return true;
	}
	return false;
}

export function reflectedFields(type: string, include: (meta: ReflectedField["meta"]) => boolean) {
	const fields: ReflectedField[] = [];
	const names = new Set<string>();
	for (let current = VibeRegistry.find(type); current; current = baseClass(current)) {
		for (let index = 0; index < current.propertyCount; index++) {
			const name = current.propertyName(index);
			if (names.has(name)) continue;
			names.add(name);
			const owner = current;
			const meta = (key: string) => owner.propertyMeta(index, key);
			if (!include(meta)) continue;
			const type = current.propertyType(index);
			const typeClass = current.propertyTypeClass(index);
			const enumNames = VibeRegistry.enumNames(type);
			const enumValues = enumNames.length ? VibeRegistry.enumValues(type) : [];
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
	"Terrain": text.terrain,
	"DebugRenderer": text.debugRenderer,
	"Camera": text.camera,
	"AudioSource": text.audioSource,
	"StaticMeshRenderer": text.staticMeshRenderer,
	"SkinnedMeshRenderer": text.skinnedMesh,
	"AnimationPlayer": text.animationPlayer,
	"AnimationPlayer.clip": text.modelAnimationClip,
	"AnimationClip": text.modelAnimationClip,
	"AmbientLight": text.ambientLight,
	"DirectionalLight": text.directionalLight,
	"PointLight": text.pointLight,
	"SpotLight": text.spotLight,
	"Texture2D": text.texture,
	"AudioClip": text.audioClip,
	"Mesh": text.mesh,
	"Material": text.material,
	"StandardMaterial": text.standardMaterial,
	"Node.position": text.position,
	"Node.euler": text.rotation,
	"Node.scale": text.scale,
	"Camera.fov": text.fieldOfView,
	"Camera.nearClip": text.nearClipPlane,
	"Camera.farClip": text.farClipPlane,
	"AudioSource.volume": text.sourceVolume,
	"AudioSource.loop": text.loop,
	"AudioSource.clip": text.audioClip,
	"MeshRenderer.mesh": text.mesh,
	"MeshRenderer.materials": text.materialSlots,
	"DirectionalLight.color": text.color,
	"DirectionalLight.illuminance": text.illuminance,
	"AmbientLight.color": text.color,
	"AmbientLight.brightness": text.brightness,
	"PointLight.color": text.color,
	"PointLight.intensity": text.intensity,
	"PointLight.range": text.range,
	"PointLight.radius": text.radius,
	"SpotLight.color": text.color,
	"SpotLight.intensity": text.intensity,
	"SpotLight.range": text.range,
	"SpotLight.radius": text.radius,
	"SpotLight.innerAngle": text.innerConeAngle,
	"SpotLight.outerAngle": text.outerConeAngle,
	"StandardMaterial.baseColor": text.baseColor,
	"StandardMaterial.baseColorTexture": text.baseColorTexture,
	"StandardMaterial.alphaMode": text.surface,
	"StandardMaterial.alphaCutoff": text.alphaCutoff,
	"Material.doubleSided": text.doubleSided,
	"AlphaMode.Opaque": text.opaque,
	"AlphaMode.Mask": text.alphaMask,
	"AlphaMode.Blend": text.alphaBlend,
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
