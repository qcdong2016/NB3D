import { PrefabInspector } from "./prefab";
import { t } from "../i18n";
import { text } from "../text";
import { projects } from "../project/store";
import { createComponent, createMemo, For, Show } from "solid-js";
import { LayerMaskField, NodeLayerField } from "./layers";
import { DetailSection, PropertyRow, axes } from "../ui/property-fields";
import { reflectedFields, type ReflectedField } from "./reflected-fields";
import { ReflectedProperties } from "./property-editors";
import { inspectorSections, type InspectorContext } from "./sections";
import { ComponentReferenceDrag } from "./component-reference-drag";
import { nativeComponentReference } from "../scripts/references";
import { EnvironmentInspector } from "./environment";
import { document, editor, runtimeDocument, inspected, setBrushPreview } from "../scene/editor-scene";
import { ScriptComponents } from "./script-components";
import { isAssetProperty, type SceneReferences } from "../scene/scene-references";

const degrees = 180 / Math.PI;

type Values = Record<string, unknown>;

function scaled(value: Vector3, scale: number) {
	return new Vector3(value.x * scale, value.y * scale, value.z * scale);
}

const editableProperty = (meta: ReflectedField["meta"]) =>
	meta("EditAnywhere") !== "false" && meta("VisibleAnywhere") !== "true" && meta("BlueprintReadOnly") !== "true";

function TransformFields(props: { node: Node; onEdit: () => void }) {
	const node = props.node;
	function write(name: string, value: unknown) {
		if (!(value instanceof Vector3)) return false;
		if (name === "position") node.position = value;
		else if (name === "euler") node.euler = scaled(value, 1 / degrees);
		else if (name === "scale") {
			const old = node.scale;
			if (axes.some(axis => Math.abs(value[axis]) < 0.0001 || Math.abs(old[axis]) < 0.0001)) return false;
			node.scale = value;
		} else return false;
		setBrushPreview(undefined);
		return true;
	}
	return <DetailSection title={t(text.transform)}>
		<ReflectedProperties type="Node" fields={reflectedFields("Node", editableProperty)}
			read={name => {
				inspected()?.transform.track();
				return name === "euler" ? scaled(node.euler, degrees) : Reflect.get(node, name);
			}}
			write={write} onEdit={props.onEdit} />
	</DetailSection>;
}

function scenePropertyBindings(props: InspectorContext, fields: readonly ReflectedField[]) {
	const { node, component } = props;
	const native = component as unknown as Record<string, unknown>;
	const properties = new Map(fields.map(field => [field.name, field]));

	function read(name: string): unknown {
		inspected()?.trackProperty(props.index, name);
		const field = properties.get(name);
		if (field?.resource) {
			inspected()?.resources.track();
			return props.resources.assetProperty(node, props.index, field, native[name], projects.sourceReference, true);
		}
		if (name in native) return native[name];
		try { return (JSON.parse(node.componentProperties(props.index)) as Values)[name]; }
		catch { return undefined; }
	}

	function write(name: string, value: unknown) {
		const field = properties.get(name);
		if (!field) return false;
		if (field.resource) {
			if (!isAssetProperty(value, field.collection)) return false;
			props.resources.setAsset(node, props.index, name, value);
			props.onResourceEdit();
			return true;
		}
		const written = name in native ? Reflect.set(component, name, value)
			: node.setComponentProperties(props.index, JSON.stringify({ [name]: value }));
		if (written) props.onEdit();
		return written;
	}

	return { read, write };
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
	onEdit: () => void;
	resources: SceneReferences;
	resourceErrors: readonly string[];
	onResourceEdit: () => void;
}) {
	const components = createMemo(() => {
		inspected()?.components.track();
		return Array.from({ length: props.node.componentCount() }, (_, i) => ({
			value: props.node.component(i), type: props.node.componentType(i),
		}));
	});
	const instance = () => props.resources.owner(props.node);
	const nodeName = () => { inspected()?.name.track(); return props.node.name(); };
	const rename = (value: string) => {
		if (value === props.node.name()) return;
		props.node.setName(value);
		props.onEdit();
	};
	return (
		<div class="editor-details">
			<div class="editor-details-header">
				<input class="editor-detail-input" aria-label={t(text.nodeName)} value={nodeName()}
					onChange={event => rename(event.currentTarget.value)} onBlur={event => rename(event.currentTarget.value)} />
				<NodeLayerField node={props.node} onEdit={props.onEdit} />
			</div>
			<Show when={!runtimeDocument() && instance()} keyed>{link =>
				<PrefabInspector link={link} />
			}</Show>
			<TransformFields node={props.node} onEdit={props.onEdit} />
			<Show when={props.node.id() === document().root.id() && props.resources.environment} keyed>{environment =>
				<EnvironmentInspector environment={environment} onEdit={props.onEdit} onResourceEdit={props.onResourceEdit} />
			}</Show>
			<For each={props.resourceErrors}>{error => <span class="editor-error" role="alert">{error}</span>}</For>
			<For each={components()}>{(item, index) => {
				const component = item.value;
				if (!component) return;
				const fields = reflectedFields(item.type, editableProperty);
				const sections = inspectorSections(item.type);
				const reflected = sections ? fields.filter(field => !sections.handled.has(field.name)) : fields;
				const context = {
					node: props.node, component, type: item.type,
					get index() { return index(); },
					get resources() { return props.resources; },
					onEdit: props.onEdit, onResourceEdit: props.onResourceEdit,
				};
				const values = scenePropertyBindings(context, fields);
				const sectionProps = Object.assign(context, values);
				return <DetailSection title={item.type}
					action={<ComponentReferenceDrag label={item.type} reference={() => nativeComponentReference(props.node, index())} />}>
					<Show when={fields.length || sections} fallback={<span class="editor-hint">{t(text.noEditableProperties)}</span>}>
						<For each={sections?.before}>{section => createComponent(section, sectionProps)}</For>
						<ReflectedProperties type={item.type} fields={reflected} {...values}
							validate={(name, value, read) => validateSceneProperty(item.type, name, value, read)} />
						<Show when={item.type === "Camera" || component instanceof Light}>
							<PropertyRow label={t(text.cullingMask)}>
								<LayerMaskField camera={component as Camera | Light} index={index()} onEdit={props.onEdit} />
							</PropertyRow>
						</Show>
						<Show when={!runtimeDocument() && instance()}>
							<button onClick={() => editor.rebuildPrefabs({ kind: "remove",
								component: props.resources.componentId(props.node, index()) })}>{t(text.removeComponent)}</button>
						</Show>
						<For each={sections?.after}>{section => createComponent(section, sectionProps)}</For>
					</Show>
				</DetailSection>;
			}}</For>
			<ScriptComponents node={props.node} resources={props.resources} onEdit={props.onEdit} />
		</div>
	);
}
