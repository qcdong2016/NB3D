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
	"NavMeshSurface.navMeshData": navigation.navMeshData,
	"NavMeshSurface.agentRadius": navigation.agentRadius,
	"NavMeshSurface.agentHeight": navigation.agentHeight,
	"NavMeshSurface.agentClimb": navigation.agentClimb,
	"NavMeshSurface.agentSlope": navigation.agentSlope,
	"NavMeshSurface.voxelSize": navigation.voxelSize,
	"NavMeshSurface.tiled": navigation.tiled,
	"NavMeshSurface.tileSize": navigation.tileSize,
	"ParticleSystem.playOnAwake": { cn: "自动播放", en: "Play on awake" },
	"ParticleSystem.looping": { cn: "循环", en: "Looping" },
	"ParticleSystem.prewarm": { cn: "预热", en: "Prewarm" },
	"ParticleSystem.worldSpace": { cn: "世界空间", en: "World space" },
	"ParticleSystem.duration": { cn: "周期（秒）", en: "Duration" },
	"ParticleSystem.startDelay": { cn: "延迟（秒）", en: "Start delay" },
	"ParticleSystem.simulationSpeed": { cn: "播放速度", en: "Simulation speed" },
	"ParticleSystem.maxParticles": { cn: "粒子上限", en: "Max particles" },
	"ParticleSystem.randomSeed": { cn: "随机种子", en: "Random seed" },
	"ParticleSystem.emissionRate": { cn: "每秒发射量", en: "Emission rate" },
	"ParticleSystem.rateOverDistance": { cn: "每单位距离", en: "Rate over distance" },
	"ParticleSystem.burstCount": { cn: "爆发数量", en: "Burst count" },
	"ParticleSystem.burstTime": { cn: "爆发时间", en: "Burst time" },
	"ParticleSystem.burstCycles": { cn: "爆发次数", en: "Burst cycles" },
	"ParticleSystem.burstInterval": { cn: "爆发间隔", en: "Burst interval" },
	"ParticleSystem.burstProbability": { cn: "爆发概率", en: "Burst probability" },
	"ParticleSystem.shape": { cn: "形状", en: "Shape" },
	"ParticleSystem.offset": { cn: "偏移", en: "Offset" },
	"ParticleSystem.radius": { cn: "半径", en: "Radius" },
	"ParticleSystem.angle": { cn: "半角（度）", en: "Angle" },
	"ParticleSystem.thickness": { cn: "厚度比例", en: "Thickness" },
	"ParticleSystem.boxSize": { cn: "盒子尺寸", en: "Box size" },
	"ParticleSystem.lifetime": { cn: "寿命（秒）", en: "Lifetime" },
	"ParticleSystem.lifetimeRandom": { cn: "寿命±", en: "Lifetime random" },
	"ParticleSystem.startSpeed": { cn: "初速度", en: "Start speed" },
	"ParticleSystem.speedRandom": { cn: "速度±", en: "Speed random" },
	"ParticleSystem.startSize": { cn: "初始大小", en: "Start size" },
	"ParticleSystem.sizeRandom": { cn: "大小±", en: "Size random" },
	"ParticleSystem.startRotation": { cn: "初始角度", en: "Start rotation" },
	"ParticleSystem.rotationRandom": { cn: "角度±", en: "Rotation random" },
	"ParticleSystem.randomTint": { cn: "随机染色", en: "Random tint" },
	"ParticleSystem.gravity": { cn: "重力", en: "Gravity" },
	"ParticleSystem.velocity": { cn: "附加速度", en: "Velocity" },
	"ParticleSystem.force": { cn: "加速度", en: "Force" },
	"ParticleSystem.drag": { cn: "阻力", en: "Drag" },
	"ParticleSystem.speedLimit": { cn: "速度上限", en: "Speed limit" },
	"ParticleSystem.spin": { cn: "自转（度/秒）", en: "Spin" },
	"ParticleSystem.startColor": { cn: "起始颜色", en: "Start color" },
	"ParticleSystem.endColor": { cn: "结束颜色", en: "End color" },
	"ParticleSystem.material": { cn: "材质", en: "Material" },
	"ParticleSystem.texture": { cn: "贴图", en: "Texture" },
	"ParticleSystem.additive": { cn: "加法混合", en: "Additive" },
	"ParticleSystem.softness": { cn: "边缘柔化", en: "Softness" },
	"ParticleSystem.facing": { cn: "朝向", en: "Facing" },
	"ParticleSystem.stretch": { cn: "速度拉伸", en: "Stretch" },
	"ParticleSystem.columns": { cn: "列数", en: "Columns" },
	"ParticleSystem.rows": { cn: "行数", en: "Rows" },
	"ParticleSystem.frameRate": { cn: "帧率", en: "Frame rate" },
	"ParticleSystem.frameCycles": { cn: "循环次数", en: "Frame cycles" },
	"ParticleSystem.randomFrame": { cn: "随机起始帧", en: "Random frame" },
	"ParticleSystem.randomRow": { cn: "随机选行", en: "Random row" },
	"ParticleSystem.frameRow": { cn: "指定行", en: "Frame row" },
	"ParticleSystem.interpolateFrames": { cn: "帧间插值", en: "Interpolate frames" },
	"ParticleShape.Point": { cn: "点", en: "Point" },
	"ParticleShape.Cone": { cn: "圆锥", en: "Cone" },
	"ParticleShape.Sphere": { cn: "球体", en: "Sphere" },
	"ParticleShape.Hemisphere": { cn: "半球", en: "Hemisphere" },
	"ParticleShape.Box": { cn: "盒子", en: "Box" },
	"ParticleShape.Circle": { cn: "圆环", en: "Circle" },
	"ParticleFacing.Billboard": { cn: "面向相机", en: "Billboard" },
	"ParticleFacing.Stretched": { cn: "沿速度拉伸", en: "Stretched" },
	"ParticleFacing.Horizontal": { cn: "水平", en: "Horizontal" },
	"AnimationPlayer.clip": text.modelAnimationClip,
	"AnimationClip": text.modelAnimationClip,
	"Texture2D": text.texture,
	"AudioClip": text.audioClip,
	"Mesh": text.mesh,
	"Material": text.material,
	"MeshShader": text.shaderResource,
	"StandardMaterial.shader": text.shaderResource,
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
