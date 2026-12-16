import type { DraggedAsset } from "../assets/drag";
import { isAssetReference } from "../assets/reference";
import { t } from "../i18n";
import { text } from "../text";
import { projects } from "../project/store";
import { createComponent, For, Show } from "solid-js";
import { DetailSection, axes } from "../ui/property-fields";
import { reflectedFields, type ReflectedField } from "./reflected-fields";
import { ReflectedProperties } from "./property-editors";
import { inspectorSections, type InspectorSectionProps } from "./sections";
import { ComponentReferenceDrag } from "./component-reference-drag";
import { nativeComponentReference } from "../scripts/references";
import { ScriptComponents } from "./script-components";
import { sceneAssetField, type SceneReferences } from "../scene/scene-references";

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

function boundValues(object: object) {
	const values = object as Values;
	return {
		read: (name: string) => values[name],
		write: (name: string, value: unknown) => name in values && Reflect.set(object, name, value),
	};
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
	return <DetailSection title={t(text.transform)}>
		<ReflectedProperties type="Node" fields={reflectedFields("Node", editableProperty)}
			read={name => {
				props.revision;
				return isTransform(name) ? transform[name](node.local()) : values.read(name);
			}}
			write={write} onEdit={props.onEdit} />
	</DetailSection>;
}

function scenePropertyBindings(props: InspectorSectionProps, fields: readonly ReflectedField[]) {
	const { node, component } = props;
	const native = component as unknown as Record<string, unknown>;
	const properties = new Map(fields.map(field => [field.name, field]));

	function read(name: string): unknown {
		const field = properties.get(name);
		const reference = field && sceneAssetField(field);
		if (!reference) {
			if (name in native) return native[name];
			try { return (JSON.parse(node.componentProperties(props.index)) as Record<string, unknown>)[name]; }
			catch { return undefined; }
		}
		props.resourceRevision;
		const { resources, index } = props;
		switch (reference) {
			case "mesh": return resources.mesh(node, index);
			case "materials": {
				const materialSlots = resources.materialSlots(node, index);
				const count = Array.isArray(native[name]) ? (native[name] as unknown[]).length : 0;
				return Array.from({ length: Math.max(count, materialSlots.length) }, (_, slot) => materialSlots[slot] ?? null);
			}
			case "animationClip": return resources.animationClip(node, index);
			case "audioClip": return resources.componentAsset(node, reference, index);
			default: {
				const value = resources.nativeAssetProperty(node, index, name);
				return value === undefined && field?.collection ? native[name] : value;
			}
		}
	}

	function write(name: string, value: unknown) {
		const field = properties.get(name);
		const reference = field && sceneAssetField(field);
		if (!reference) {
			const written = name in native ? Reflect.set(component, name, value)
				: node.setComponentProperties(props.index, JSON.stringify({ [name]: value }));
			if (written) props.onEdit();
			return written;
		}
		const { resources, index } = props;
		if (reference === "native") {
			if (value !== null && !isAssetReference(value) &&
				!(Array.isArray(value) && value.every(item => item === null || isAssetReference(item)))) return false;
			resources.setNativeAssetProperty(node, index, name, value);
		} else if (reference === "materials") {
			if (!Array.isArray(value) || !value.every(item => item === null || isAssetReference(item))) return false;
			let count = value.length;
			const savedCount = resources.materialSlots(node, index).length;
			while (count > savedCount && value[count - 1] === null) count--;
			resources.setMaterialSlots(node, index, value.slice(0, count));
		} else {
			if (value !== null && !isAssetReference(value)) return false;
			if (reference === "mesh") resources.setMesh(node, index, value);
			else if (reference === "animationClip") {
				if (!value) return false;
				resources.setAnimationClip(node, index, value);
			} else resources.setComponentAsset(node, reference, index, value);
		}
		props.onResourceEdit();
		return true;
	}

	function acceptsAsset(field: ReflectedField, entry: DraggedAsset) {
		switch (sceneAssetField(field)) {
			case "mesh": {
				if (props.type !== "SkinMeshDrawable") return true;
				const reference = props.resources.componentAsset(node, "skeleton", props.index);
				const item = entry.subasset;
				if (!reference || item?.kind !== "mesh" || item.data.skeleton === undefined) return false;
				const skeleton = projects.modelSubasset(reference);
				return skeleton?.kind === "skeleton" && skeleton.index === item.data.skeleton &&
					projects.assetEntry(reference)?.guid === entry.guid;
			}
			case "animationClip": {
				const reference = props.resources.animationClip(node, props.index);
				const model = reference && projects.modelSubasset(reference)?.kind === "clip" ? projects.assetEntry(reference) : undefined;
				return Boolean(model && entry.guid === model.guid);
			}
			default: return true;
		}
	}

	return {
		read, write, acceptsAsset,
		has: (name: string) => {
			const field = properties.get(name);
			return !field || sceneAssetField(field) !== "animationClip" || Boolean(read(name));
		},
	};
}

function validateSceneProperty(type: string, name: string, value: unknown, read: (name: string) => unknown) {
	if (type !== "Camera" || typeof value !== "number") return true;
	switch (name) {
		case "fov": return value > 0 && value < Math.PI;
		case "nearClip": return value > 0 && value < Number(read("farClip"));
		case "farClip": return value > Number(read("nearClip"));
		default: return true;
	}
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
				<input class="editor-detail-input" aria-label={t(text.nodeName)} value={props.node.name()}
					onChange={event => rename(event.currentTarget.value)} onBlur={event => rename(event.currentTarget.value)} />
			</div>
			<TransformFields node={props.node} revision={props.transformRevision} onTransform={props.onTransform} onEdit={props.onEdit} />
			<For each={props.resourceErrors}>{error => <span class="editor-error" role="alert">{error}</span>}</For>
			<For each={components}>{(item, index) => {
				const component = item.value;
				if (!component) return;
				const fields = reflectedFields(item.type, editableProperty);
				const extra = inspectorSections(item.type);
				const context = {
					node: props.node, component, type: item.type,
					get index() { return index(); },
					get resources() { return props.resources; },
					get resourceRevision() { return props.resourceRevision; },
					onEdit: props.onEdit, onResourceEdit: props.onResourceEdit,
				};
				const values = scenePropertyBindings(context, fields);
				return <DetailSection title={item.type}
					action={<ComponentReferenceDrag label={item.type} reference={() => nativeComponentReference(props.node, index())} />}>
					<Show when={fields.length || extra.length} fallback={<span class="editor-hint">{t(text.noEditableProperties)}</span>}>
						<ReflectedProperties type={item.type} fields={fields} {...values}
							validate={(name, value, read) => validateSceneProperty(item.type, name, value, read)} />
						<For each={extra}>{section => createComponent(section, context)}</For>
					</Show>
				</DetailSection>;
			}}</For>
			<ScriptComponents node={props.node} resources={props.resources} onEdit={props.onEdit} />
		</div>
	);
}
