import { createSignal, For, Show, type JSX } from "solid-js";

export function DetailSection(props: { title: string; children: JSX.Element }) {
	const [open, setOpen] = createSignal(true);
	return (
		<div class="property-section editor-detail-section">
			<button class="editor-detail-heading" aria-expanded={open() ? "true" : "false"} onClick={() => setOpen(!open())}>
				<span class="editor-detail-arrow" aria-hidden="true">{open() ? "\uF0D7" : "\uF0DA"}</span>
				<span>{props.title}</span>
			</button>
			<Show when={open()} fallback={<div />}><div class="editor-detail-fields">{props.children}</div></Show>
		</div>
	);
}

export function PropertyRow(props: { label: string; children: JSX.Element }) {
	return <div class="editor-detail-row"><span class="editor-detail-label">{props.label}</span>
		<div class="editor-detail-value">{props.children}</div></div>;
}

export function NumberInput(props: { label: string; read: () => number; write: (value: number) => boolean }) {
	const display = () => String(Number(props.read().toPrecision(7)));
	const [invalid, setInvalid] = createSignal(false);
	return <input class={invalid() ? "editor-detail-input editor-invalid" : "editor-detail-input"}
		aria-label={props.label} value={display()} onInput={() => setInvalid(false)} onChange={event => {
			const text = event.target.value.trim();
			const value = Math.fround(Number(text));
			const accepted = text !== "" && Number.isFinite(value) && props.write(value);
			setInvalid(!accepted);
			if (accepted) event.target.value = display();
		}} />;
}

const axes = ["x", "y", "z"] as const;
type Axis = typeof axes[number];

function VectorProperty(props: { label: string; read: () => Vector3; write: (value: Vector3) => boolean }) {
	return <PropertyRow label={props.label}>
		<For each={axes}>{axis => (
			<div class="editor-vector-axis">
				<span class={`editor-axis-label editor-axis-${axis}`}>{axis.toUpperCase()}</span>
				<NumberInput label={props.label + " " + axis.toUpperCase()} read={() => props.read()[axis]} write={number => {
					const current = props.read();
					const vector = new Vector3(current.x, current.y, current.z);
					vector[axis] = number;
					return props.write(vector);
				}} />
			</div>
		)}</For>
	</PropertyRow>;
}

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

function ComponentFields(props: { component: Component; type: string }) {
	const values = props.component as unknown as Record<string, unknown>;
	const keys = editableFields(props.component).filter(key => {
		const value = values[key];
		return typeof value === "number" || typeof value === "boolean" || typeof value === "string" || isVector(value);
	});
	return (
		<DetailSection title={props.type}>
			<Show when={keys.length} fallback={<span class="editor-hint">无可编辑属性</span>}>
				<For each={keys}>{key => {
					const initial = values[key];
					if (isVector(initial)) return <VectorProperty label={key} read={() => values[key] as Vector3}
						write={value => { values[key] = value; return true; }} />;
					if (typeof initial === "boolean") {
						const [value, setValue] = createSignal(initial);
						return <PropertyRow label={key}><button aria-pressed={value() ? "true" : "false"} onClick={() => {
							values[key] = !value();
							setValue(Boolean(values[key]));
						}}>{value() ? "开" : "关"}</button></PropertyRow>;
					}
					if (typeof initial === "string") return <PropertyRow label={key}>
						<input class="editor-detail-input" aria-label={key} value={initial}
							onChange={event => { values[key] = event.target.value; }} />
					</PropertyRow>;
					return <PropertyRow label={key}><NumberInput label={key} read={() => Number(values[key])} write={value => {
						if (props.type === "Camera" && ((key === "fov" && (value <= 0 || value >= Math.PI)) ||
							(key === "nearClip" && (value <= 0 || value >= Number(values.farClip))) ||
							(key === "farClip" && value <= Number(values.nearClip)))) return false;
						values[key] = value;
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
	onTransform: () => void;
	terrain: (terrain: Terrain) => JSX.Element;
}) {
	const components = Array.from({ length: props.node.componentCount() }, (_, i) => ({
		value: props.node.component(i), type: props.node.componentType(i),
	}));
	return (
		<div class="editor-details">
			<div class="editor-details-header">
				<input class="editor-detail-input" aria-label="节点名称" value={props.node.name()} onChange={event => {
					props.node.setName(event.target.value);
					props.onRename();
				}} />
			</div>
			<TransformFields node={props.node} onTransform={props.onTransform} />
			<For each={components}>{item => item.value && (item.type === "Terrain"
				? props.terrain(item.value as Terrain) : <ComponentFields component={item.value} type={item.type} />)}</For>
		</div>
	);
}
