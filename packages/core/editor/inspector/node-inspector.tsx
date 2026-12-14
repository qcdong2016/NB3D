import { t } from "../i18n";
import { createComponent, createSignal, For, Show } from "solid-js";
import { BooleanField, DetailSection, NumberInput, PropertyRow, VectorProperty, axes } from "../ui/property-fields";
import { ColorField } from "../ui/color-field";
import { Dropdown } from "../ui/dropdown";
import { reflectedLabel, matches, propertyLabel, reflectedFields, type ReflectedField } from "./reflected-fields";
import { inspectorSections, validateInspectorProperty } from "./sections";
import { ComponentReferenceDrag, nativeComponentReference } from "./component-reference-drag";
import { ScriptComponents } from "./script-components";
import type { SceneReferences } from "../scene/scene-references";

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


type Values = Record<string, unknown>;

function boundValues(object: object, fallback?: (name: string) => unknown,
	writeFallback?: (name: string, value: unknown) => boolean) {
	const values = object as Values;
	return {
		read: (name: string) => name in values ? values[name] : fallback?.(name),
		write: (name: string, value: unknown) => name in values
			? Reflect.set(object, name, value) : writeFallback?.(name, value) ?? false,
	};
}

function ReflectedFieldEditor(props: {
	field: ReflectedField;
	label: string;
	read: () => unknown;
	write: (value: unknown) => boolean;
}) {
	const { field, read, write } = props;
	const initial = read();
	if (field.options && typeof initial === "number") {
		const options = field.options.map(option => ({
			value: String(option.value), get label() { return reflectedLabel(field.type + "." + option.name, option.name); },
		}));
		return <PropertyRow label={props.label}><Dropdown label={props.label} value={String(read())}
			options={options} onChange={value => write(Number(value))} /></PropertyRow>;
	}
	if (initial instanceof Color) return <ColorField label={props.label} alpha read={() => {
		const { r, g, b, a } = read() as Color;
		return [r, g, b, a];
	}} write={value => write(new Color(...value))} />;
	if (field.type === "Vector3" && initial instanceof Vector3)
		return <VectorProperty label={props.label} range={field.range} step={field.step} read={() => read() as Vector3} write={write} />;
	if (field.type === "bool" && typeof initial === "boolean")
		return <BooleanField label={props.label} checked={Boolean(read())} onChange={write} />;
	if (typeof initial === "string") {
		const commit = (value: string) => { if (value !== read()) write(value); };
		return <PropertyRow label={props.label}><input class="editor-detail-input" aria-label={props.label} value={String(read())}
			onChange={event => commit(event.currentTarget.value)} onBlur={event => commit(event.currentTarget.value)} /></PropertyRow>;
	}
	if (typeof initial === "number")
		return <PropertyRow label={props.label}><NumberInput label={props.label} range={field.range} step={field.step} read={() => Number(read())} write={value => {
			if (/^(?:u?int|unsigned|size_t|long)/.test(field.type) && !Number.isInteger(value)) return false;
			return write(value);
		}} /></PropertyRow>;
	if (Array.isArray(initial) && initial.every(value => typeof value === "number")) {
		return <PropertyRow label={props.label}><For each={initial}>{(_, index) =>
			<NumberInput label={props.label + " " + (index() + 1)} range={field.range} step={field.step} read={() => (read() as number[])[index()]}
				write={value => {
					const next = [...read() as number[]];
					next[index()] = value;
					return write(next);
				}} />
		}</For></PropertyRow>;
	}
}

function ReflectedProperties(props: {
	type: string;
	fields: readonly ReflectedField[];
	read: (name: string) => unknown;
	write: (name: string, value: unknown) => boolean;
	onEdit: () => void;
}) {
	const [revision, refresh] = createSignal(0);
	const read = (name: string) => { revision(); return props.read(name); };
	return <For each={props.fields}>{field => {
		const condition = field.meta("EditCondition");
		return <Show when={!condition || matches(condition, props.fields, read)}>
			<ReflectedFieldEditor field={field} label={propertyLabel(props.type, field)} read={() => read(field.name)} write={value => {
				if (typeof value === "number" && !validateInspectorProperty(props.type, field.name, value, read)) return false;
				if (!props.write(field.name, value)) return false;
				refresh(value => value + 1);
				props.onEdit();
				return true;
			}} />
		</Show>;
	}}</For>;
}

const editableProperty = (meta: ReflectedField["meta"]) =>
	meta("EditAnywhere") !== "false" && meta("VisibleAnywhere") !== "true" && meta("BlueprintReadOnly") !== "true";

function TransformFields(props: { node: Node; revision: number; onTransform: () => void; onEdit: () => void }) {
	const node = props.node;
	const values = boundValues(node);
	const transform = {
		position: (m: Matrix) => new Vector3(m._41, m._42, m._43),
		euler: matrixRotation,
		scale: matrixScale,
	};
	const isTransform = (name: string): name is keyof typeof transform => Object.hasOwn(transform, name);
	function write(name: string, value: unknown) {
		if (!isTransform(name)) return values.write(name, value);
		const v = value as Vector3;
		const m = node.local();
		if (name === "position") {
			m._41 = v.x; m._42 = v.y; m._43 = v.z;
			node.setLocal(m);
		} else if (name === "euler") {
			node.setLocal(Matrix.translate(transform.position(m)).mul(Matrix.rotateY(v.y / degrees))
				.mul(Matrix.rotateX(v.x / degrees)).mul(Matrix.rotateZ(v.z / degrees)).mul(Matrix.scale(matrixScale(m))));
		} else {
			const old = matrixScale(m);
			if (axes.some(axis => Math.abs(v[axis]) < 0.0001 || Math.abs(old[axis]) < 0.0001)) return false;
			m._11 *= v.x / old.x; m._12 *= v.x / old.x; m._13 *= v.x / old.x;
			m._21 *= v.y / old.y; m._22 *= v.y / old.y; m._23 *= v.y / old.y;
			m._31 *= v.z / old.z; m._32 *= v.z / old.z; m._33 *= v.z / old.z;
			node.setLocal(m);
		}
		props.onTransform();
		return true;
	}
	return <DetailSection title={t("transform")}>
		<ReflectedProperties type="Node" fields={reflectedFields("Node", editableProperty)}
			read={name => {
				props.revision;
				return isTransform(name) ? transform[name](node.local()) : values.read(name);
			}}
			write={write} onEdit={props.onEdit} />
	</DetailSection>;
}

export function Inspector(props: {
	node: Node;
	transformRevision: number;
	onRename: () => void;
	onEdit: () => void;
	onTransform: () => void;
	resources: SceneReferences;
	resourceRevision: number;
	resourceErrors: readonly string[];
	onResourceEdit: () => void;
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
				<input class="editor-detail-input" aria-label={t("nodeName")} value={props.node.name()}
					onChange={event => rename(event.currentTarget.value)} onBlur={event => rename(event.currentTarget.value)} />
			</div>
			<TransformFields node={props.node} revision={props.transformRevision} onTransform={props.onTransform} onEdit={props.onEdit} />
			<For each={props.resourceErrors}>{error => <span class="editor-error" role="alert">{error}</span>}</For>
			<For each={components}>{(item, index) => {
				const component = item.value;
				if (!component) return;
				const fields = reflectedFields(item.type, editableProperty);
				const extra = inspectorSections(item.type);
				const values = boundValues(component,
					name => {
						try { return (JSON.parse(props.node.componentProperties(index())) as Values)[name]; }
						catch { return undefined; }
					},
					(name, value) => props.node.setComponentProperties(index(), JSON.stringify({ [name]: value })));
				return <DetailSection title={reflectedLabel(item.type, item.type)}
					action={<ComponentReferenceDrag label={reflectedLabel(item.type, item.type)} reference={() => nativeComponentReference(props.node, index())} />}>
					<Show when={fields.length || extra.length} fallback={<span class="editor-hint">{t("noEditableProperties")}</span>}>
						<ReflectedProperties type={item.type} fields={fields} {...values} onEdit={props.onEdit} />
						<For each={extra}>{section => createComponent(section, {
							node: props.node, component, type: item.type,
							get index() { return index(); },
							get resources() { return props.resources; },
							get resourceRevision() { return props.resourceRevision; },
							onEdit: props.onEdit, onResourceEdit: props.onResourceEdit,
						})}</For>
					</Show>
				</DetailSection>;
			}}</For>
			<ScriptComponents node={props.node} resources={props.resources} onEdit={props.onEdit} />
		</div>
	);
}
