import { createSignal, For, onCleanup, Show, type JSX } from "solid-js";

import { BooleanField, DetailSection, NumberInput, PropertyRow, VectorProperty, axes, type Axis } from "./ui/property-fields";

import { AssetDropField } from "./ui/asset-drop-field";
import { ColorField } from "./ui/color-field";
import { basename } from "./assets/files";
import { assets } from "./project";
import { currentMesh, meshDrawable, twoSidedMaterial, type SceneReferences } from "./scene-references";

const degrees = 180 / Math.PI;

function matrixScale(m: Matrix) {
	const x = Math.hypot(m._11, m._12, m._13);
	const y = Math.hypot(m._21, m._22, m._23);
	const z = Math.hypot(m._31, m._32, m._33);
	const determinant = m._11 * (m._22 * m._33 - m._23 * m._32)
		- m._21 * (m._12 * m._33 - m._13 * m._32) + m._31 * (m._12 * m._23 - m._13 * m._22);
	return new Vector3(determinant < 0 ? -x : x, y, z);
}

function matrixRotation(m: Matrix) {
	const scale = matrixScale(m);
	const sine = Math.max(-1, Math.min(1, -m._32 / scale.z));
	const x = Math.asin(sine);
	if (Math.abs(sine) > 0.999999)
		return new Vector3(x * degrees, Math.atan2(-m._13 / scale.x, m._11 / scale.x) * degrees, 0);
	return new Vector3(x * degrees, Math.atan2(m._31, m._33) * degrees,
		Math.atan2(m._12 / scale.x, m._22 / scale.y) * degrees);
}

function TransformFields(props: { node: Node; onTransform: () => void }) {
	const [revision, refresh] = createSignal(0);
	const matrix = () => { revision(); return props.node.local(); };
	const position = (m: Matrix) => new Vector3(m._41, m._42, m._43);
	const write = (m: Matrix) => {
		props.node.setLocal(m);
		refresh(value => value + 1);
		props.onTransform();
		return true;
	};
	const rotationWrite = (v: Vector3) => {
		const m = matrix(), scale = matrixScale(m);
		return write(Matrix.translate(position(m)).mul(Matrix.rotateY(v.y / degrees))
			.mul(Matrix.rotateX(v.x / degrees)).mul(Matrix.rotateZ(v.z / degrees)).mul(Matrix.scale(scale)));
	};
	const scaleWrite = (v: Vector3) => {
		const m = matrix(), old = matrixScale(m);
		if (axes.some(axis => Math.abs(v[axis]) < 0.0001 || Math.abs(old[axis]) < 0.0001)) return false;
		const x = v.x / old.x, y = v.y / old.y, z = v.z / old.z;
		m._11 *= x; m._12 *= x; m._13 *= x;
		m._21 *= y; m._22 *= y; m._23 *= y;
		m._31 *= z; m._32 *= z; m._33 *= z;
		return write(m);
	};
	return (
		<DetailSection title="变换">
			<VectorProperty label="位置" read={() => position(matrix())} write={v => {
				const m = matrix();
				m._41 = v.x; m._42 = v.y; m._43 = v.z;
				return write(m);
			}} />
			<VectorProperty label="旋转" read={() => matrixRotation(matrix())} write={rotationWrite} />
			<VectorProperty label="缩放" read={() => matrixScale(matrix())} write={scaleWrite} />
		</DetailSection>
	);
}

function editableFields(component: Component) {
	const keys = new Set<string>();
	for (let proto = Object.getPrototypeOf(component); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
		for (const key of Object.getOwnPropertyNames(proto)) {
			const field = Object.getOwnPropertyDescriptor(proto, key);
			if (field?.get && field.set) keys.add(key);
		}
	}
	return [...keys];
}

function isVector(value: unknown): value is Vector3 {
	const vector = value as Partial<Record<Axis, unknown>> | undefined;
	return typeof vector === "object" && vector !== null && axes.every(axis => typeof vector[axis] === "number");
}

export function referenceLabel(reference: string) {
	if (reference === twoSidedMaterial) return "内置双面材质";
	if (reference.startsWith("builtin:")) return reference.slice(8);
	const entry = assets().find(asset => asset.guid === reference);
	return entry ? basename(entry.path) : "缺失 · " + reference;
}

function MeshProperty(props: { reference: () => string | null | undefined; skinned: boolean; set: (reference: string | null) => void }) {
	const value = () => props.reference();
	return <PropertyRow label="网格">
		<AssetDropField typeLabel="Mesh" value={value() ? referenceLabel(value()!) : undefined}
			title={value() ?? undefined} accepts={entry => !props.skinned && entry.imported?.kind === "mesh"}
			onDrop={entry => { if (entry.guid) props.set(entry.guid); }}
			onClear={() => props.set(null)} />
	</PropertyRow>;
}

function ComponentFields(props: { component: Component; type: string; onEdit: () => void }) {
	const values = props.component as unknown as Record<string, unknown>;
	const keys = editableFields(props.component).filter(key => {
		const value = values[key];
		return typeof value === "number" || typeof value === "boolean" || typeof value === "string" ||
			value instanceof Color || isVector(value);
	});
	return (
		<DetailSection title={props.type}>
			<Show when={keys.length} fallback={<span class="editor-hint">无可编辑属性</span>}>
				<For each={keys}>{key => {
					const initial = values[key];
					if (initial instanceof Color) return <ColorField label={key} alpha read={() => {
						const { r, g, b, a } = values[key] as Color;
						return [r, g, b, a];
					}} write={color => { values[key] = new Color(...color); props.onEdit(); return true; }} />;
					if (isVector(initial)) return <VectorProperty label={key} read={() => values[key] as Vector3}
						write={value => { values[key] = value; props.onEdit(); return true; }} />;
					if (typeof initial === "boolean") {
						const [value, setValue] = createSignal(initial);
						return <BooleanField label={key} checked={value()} onChange={checked => {
							values[key] = checked;
							props.onEdit();
							setValue(Boolean(values[key]));
						}} />;
					}
					if (typeof initial === "string") {
						const commit = (value: string) => {
							if (values[key] === value) return;
							values[key] = value;
							props.onEdit();
						};
						return <PropertyRow label={key}>
							<input class="editor-detail-input" aria-label={key} value={initial}
								onChange={event => commit(event.currentTarget.value)} onBlur={event => commit(event.currentTarget.value)} />
						</PropertyRow>;
					}
					return <PropertyRow label={key}><NumberInput label={key} read={() => Number(values[key])} write={value => {
						if (props.type === "Camera" && ((key === "fov" && (value <= 0 || value >= Math.PI)) ||
							(key === "nearClip" && (value <= 0 || value >= Number(values.farClip))) ||
							(key === "farClip" && value <= Number(values.nearClip)))) return false;
						values[key] = value;
						props.onEdit();
						return true;
					}} /></PropertyRow>;
				}}</For>
			</Show>
		</DetailSection>
	);
}

function AudioSourceFields(props: {
	source: AudioSource;
	reference: () => string | undefined;
	setReference: (reference: string | null) => void;
	onEdit: () => void;
}) {
	const [loop, setLoop] = createSignal(props.source.loop);
	const [error, setError] = createSignal("");
	const [previewing, setPreviewing] = createSignal(false);
	const stop = () => {
		if (previewing()) props.source.stop();
		setPreviewing(false);
		setError("");
	};
	onCleanup(stop);
	const setReference = (reference: string | null) => {
		stop();
		props.setReference(reference);
	};
	return <DetailSection title="AudioSource">
		<PropertyRow label="音频片段">
			<AssetDropField typeLabel="AudioClip"
				value={props.reference() ? referenceLabel(props.reference()!) : undefined}
				title={props.reference()} accepts={entry => entry.imported?.kind === "audio"}
				onDrop={entry => { if (entry.guid) setReference(entry.guid); }}
				onClear={() => setReference(null)} />
		</PropertyRow>
		<BooleanField label="循环" checked={loop()} onChange={value => {
			props.source.loop = value;
			setLoop(value);
			props.onEdit();
		}} />
		<PropertyRow label="音量">
			<NumberInput label="音源音量" read={() => props.source.volume} write={value => {
				if (value < 0 || value > 1) return false;
				props.source.volume = value;
				props.onEdit();
				return true;
			}} />
		</PropertyRow>
		<PropertyRow label="主音量">
			<NumberInput label="主音量" read={() => AudioMixer.masterVolume()} write={value => {
				if (value < 0 || value > 1) return false;
				AudioMixer.setMasterVolume(value);
				return true;
			}} />
		</PropertyRow>
		<div class="row">
			<button disabled={!props.reference()} onClick={() => {
				const played = props.source.play();
				setPreviewing(played);
				setError(played ? "" : "无法播放音频，请检查音频资源和输出设备");
			}}>试听</button>
			<button disabled={!previewing()} onClick={stop}>停止</button>
		</div>
		<Show when={error()}><span class="editor-error" role="alert">{error()}</span></Show>
	</DetailSection>;
}

export function Inspector(props: {
	node: Node;
	onRename: () => void;
	onEdit: () => void;
	onTransform: () => void;
	resources: SceneReferences;
	resourceRevision: number;
	resourceErrors: readonly string[];
	onResourceEdit: () => void;
	terrain: (terrain: Terrain) => JSX.Element;
}) {
	const components = Array.from({ length: props.node.componentCount() }, (_, i) => ({
		value: props.node.component(i), type: props.node.componentType(i),
	}));
	const rename = (value: string) => {
		if (value === props.node.name()) return;
		props.node.setName(value);
		props.onRename();
	};
	return (
		<div class="editor-details">
			<div class="editor-details-header">
				<input class="editor-detail-input" aria-label="节点名称" value={props.node.name()}
					onChange={event => rename(event.currentTarget.value)} onBlur={event => rename(event.currentTarget.value)} />
			</div>
			<TransformFields node={props.node} onTransform={props.onTransform} />
			<For each={props.resourceErrors}>{error => <span class="editor-error" role="alert">{error}</span>}</For>
			<For each={components}>{(item, index) => {
				if (!item.value) return;
				if (item.type === "Terrain") return props.terrain(item.value as Terrain);
				if (item.type === "AudioSource") return <AudioSourceFields source={item.value as AudioSource}
					reference={() => { props.resourceRevision; return props.resources.audioClip(props.node, index()); }}
					setReference={reference => {
						props.resources.setAudioClip(props.node, index(), reference);
						props.onResourceEdit();
					}} onEdit={props.onEdit} />;
				if (item.type === "InstancedMeshDrawable" || item.type === "SkinMeshDrawable") {
					const slots = () => {
						props.resourceRevision;
						const count = currentMesh(meshDrawable(props.node, index()))?.subMeshCount() ?? 0;
						const saved = props.resources.materialSlots(props.node, index()).length;
						const fallback = props.resources.materialFallback(props.node, index());
						return Array.from({ length: Math.max(count, saved, fallback ? 1 : 0) }, (_, slot) => slot);
					};
					return <DetailSection title={item.type}>
						<MeshProperty skinned={item.type === "SkinMeshDrawable"}
							reference={() => { props.resourceRevision; return props.resources.mesh(props.node, index()); }}
							set={reference => { props.resources.setMesh(props.node, index(), reference); props.onResourceEdit(); }} />
						<For each={slots()}>{slot => {
							const reference = () => {
								props.resourceRevision;
								const saved = props.resources.materialSlots(props.node, index());
								return slot < saved.length ? saved[slot] : props.resources.materialFallback(props.node, index());
							};
							const set = (guid: string | null) => {
								props.resources.setMaterial(props.node, index(), slot, guid);
								props.onResourceEdit();
							};
							return <PropertyRow label={"材质槽 " + (slot + 1)}>
								<AssetDropField typeLabel="Material" value={reference() ? referenceLabel(reference()!) : undefined}
									title={reference() ?? undefined} accepts={entry => Boolean(entry.material)}
									onDrop={entry => { if (entry.guid) set(entry.guid); }} onClear={() => set(null)} />
							</PropertyRow>;
						}}</For>
					</DetailSection>;
				}
				return <ComponentFields component={item.value} type={item.type} onEdit={props.onEdit} />;
			}}</For>
		</div>
	);
}
