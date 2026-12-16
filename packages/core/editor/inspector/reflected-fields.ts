import { t, type MessageKey } from "../i18n";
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

const labels: Readonly<Partial<Record<string, MessageKey>>> = {
	"Terrain": "terrain",
	"DebugRenderer": "debugRenderer",
	"Camera": "camera",
	"AudioSource": "audioSource",
	"InstancedMeshDrawable": "instancedMesh",
	"SkinMeshDrawable": "skinnedMesh",
	"AnimationPlayer": "animationPlayer",
	"AnimationPlayer.clip": "modelAnimationClip",
	"AnimationClip": "modelAnimationClip",
	"AmbientLight": "ambientLight",
	"DirectionalLight": "directionalLight",
	"PointLight": "pointLight",
	"SpotLight": "spotLight",
	"Texture2D": "texture",
	"AudioClip": "audioClip",
	"Mesh": "mesh",
	"Material": "material",
	"StandardMaterial": "standardMaterial",
	"Node.position": "position",
	"Node.euler": "rotation",
	"Node.scale": "scale",
	"Camera.fov": "fieldOfView",
	"Camera.nearClip": "nearClipPlane",
	"Camera.farClip": "farClipPlane",
	"AudioSource.volume": "sourceVolume",
	"AudioSource.loop": "loop",
	"AudioSource.clip": "audioClip",
	"MeshRenderer.mesh": "mesh",
	"MeshRenderer.materials": "materialSlots",
	"DirectionalLight.color": "color",
	"DirectionalLight.illuminance": "illuminance",
	"AmbientLight.color": "color",
	"AmbientLight.brightness": "brightness",
	"PointLight.color": "color",
	"PointLight.intensity": "intensity",
	"PointLight.range": "range",
	"PointLight.radius": "radius",
	"SpotLight.color": "color",
	"SpotLight.intensity": "intensity",
	"SpotLight.range": "range",
	"SpotLight.radius": "radius",
	"SpotLight.innerAngle": "innerConeAngle",
	"SpotLight.outerAngle": "outerConeAngle",
	"StandardMaterial.baseColor": "baseColor",
	"StandardMaterial.baseColorTexture": "baseColorTexture",
	"StandardMaterial.alphaMode": "surface",
	"StandardMaterial.alphaCutoff": "alphaCutoff",
	"Material.doubleSided": "doubleSided",
	"AlphaMode.Opaque": "opaque",
	"AlphaMode.Mask": "alphaMask",
	"AlphaMode.Blend": "alphaBlend",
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
