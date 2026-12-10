export interface ReflectedField {
	name: string;
	type: string;
	meta: (key: string) => string;
	owner: string;
	options?: { name: string; value: number }[];
	resource?: string;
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
				range: limits.length === 2 && limits.every(Boolean) && Number.isFinite(min) &&
					Number.isFinite(max) && min <= max ? [min, max] : undefined,
				step: Number.isFinite(step) && step > 0 ? step : undefined,
			});
		}
	}
	return fields;
}

export const labels: Readonly<Record<string, string>> = {
	"Terrain": "Terrain · 地形",
	"Node.position": "位置",
	"Node.euler": "旋转",
	"Node.scale": "缩放",
	"Camera.fov": "视野角",
	"Camera.nearClip": "近裁剪面",
	"Camera.farClip": "远裁剪面",
	"AudioSource.volume": "音源音量",
	"AudioSource.loop": "循环",
	"AudioSource.clip": "音频片段",
	"AudioMixer.masterVolume": "主音量",
	"MeshRenderer.mesh": "网格",
	"MeshRenderer.materials": "材质槽",
	"DirectionalLight.color": "颜色",
	"DirectionalLight.illuminance": "照度",
	"AmbientLight.color": "颜色",
	"AmbientLight.brightness": "亮度",
	"PointLight.color": "颜色",
	"PointLight.intensity": "强度",
	"PointLight.range": "范围",
	"PointLight.radius": "半径",
	"SpotLight.color": "颜色",
	"SpotLight.intensity": "强度",
	"SpotLight.range": "范围",
	"SpotLight.radius": "半径",
	"SpotLight.innerAngle": "内锥角",
	"SpotLight.outerAngle": "外锥角",
	"StandardMaterial.baseColor": "基础颜色",
	"StandardMaterial.baseColorTexture": "基础贴图",
	"StandardMaterial.alphaMode": "表面",
	"StandardMaterial.alphaCutoff": "裁剪阈值",
	"Material.doubleSided": "双面渲染",
	"AlphaMode.Opaque": "不透明",
	"AlphaMode.Mask": "裁剪",
	"AlphaMode.Blend": "混合",
};

export function matches(condition: string, fields: readonly ReflectedField[], read: (name: string) => unknown) {
	const [name, expected] = condition.split("=");
	const option = fields.find(field => field.name === name)?.options?.find(option => option.name === expected);
	return option ? read(name) === option.value : String(read(name)) === expected;
}

export function propertyLabel(type: string, field: ReflectedField) {
	return labels[type + "." + field.name] ?? labels[field.owner + "." + field.name] ?? field.name;
}
