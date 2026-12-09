import { createSignal, For, Show, type JSX } from "solid-js";

import { DetailSection, NumberInput, PropertyRow, VectorProperty, axes, type Axis } from "./ui/property-fields";

import { AssetDropField } from "./ui/asset-drop-field";
import { basename } from "./assets/files";
import { projects } from "./project-store";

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

function MeshProperty(props: { drawable: InstancedMeshDrawable; onEdit: () => void }) {
	const [path, setPath] = createSignal(props.drawable.mesh?.assetPath());
	const [error, setError] = createSignal("");
	return <PropertyRow label="mesh">
		<div class="editor-mesh-reference">
			<AssetDropField typeLabel="Mesh" value={path() === undefined ? undefined : basename(path() ?? "") || "Mesh"}
				title={path()} accepts={entry => entry.imported?.kind === "mesh"}
				onDrop={entry => {
					const mesh = projects.importedMesh(entry.path);
					if (!mesh || mesh.skinned()) {
						setError("无法加载模型：" + basename(entry.path));
						return;
					}
					props.drawable.mesh = mesh;
					props.onEdit();
					setPath(mesh.assetPath());
					setError("");
				}}
				onClear={() => {
					props.drawable.mesh = undefined;
					props.onEdit();
					setPath(undefined);
					setError("");
				}} />
			<Show when={error()}><span class="editor-error" role="alert">{error()}</span></Show>
		</div>
	</PropertyRow>;
}

function ComponentFields(props: { component: Component; type: string; onEdit: () => void }) {
	const values = props.component as unknown as Record<string, unknown>;
	const mesh = props.type === "InstancedMeshDrawable" ? props.component as InstancedMeshDrawable : undefined;
	const keys = editableFields(props.component).filter(key => {
		if (mesh && key === "mesh") return true;
		const value = values[key];
		return typeof value === "number" || typeof value === "boolean" || typeof value === "string" || isVector(value);
	});
	return (
		<DetailSection title={props.type}>
			<Show when={keys.length} fallback={<span class="editor-hint">无可编辑属性</span>}>
				<For each={keys}>{key => {
					if (mesh && key === "mesh") return <MeshProperty drawable={mesh} onEdit={props.onEdit} />;
					const initial = values[key];
					if (isVector(initial)) return <VectorProperty label={key} read={() => values[key] as Vector3}
						write={value => { values[key] = value; props.onEdit(); return true; }} />;
					if (typeof initial === "boolean") {
						const [value, setValue] = createSignal(initial);
						return <PropertyRow label={key}><button aria-pressed={value() ? "true" : "false"} onClick={() => {
							values[key] = !value();
							props.onEdit();
							setValue(Boolean(values[key]));
						}}>{value() ? "开" : "关"}</button></PropertyRow>;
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

export function Inspector(props: {
	node: Node;
	onRename: () => void;
	onEdit: () => void;
	onTransform: () => void;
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
			<For each={components}>{item => item.value && (item.type === "Terrain"
				? props.terrain(item.value as Terrain) : <ComponentFields component={item.value} type={item.type} onEdit={props.onEdit} />)}</For>
		</div>
	);
}
