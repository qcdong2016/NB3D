import { createComponent, createMemo, createSignal, For, Show, type Component as Editor } from "solid-js";
import { draggedAssetReference, type DraggedAsset } from "../assets/drag";
import { assetObjectType, isAssetReference } from "../assets/reference";
import { t } from "../i18n";
import { text } from "../text";
import { document, hierarchyRevision, locateNode } from "../scene/editor-scene";
import { scriptReferenceFormat } from "../scripts/reference-drag";
import { matchingComponents, referencedComponent, type ScriptReference } from "../scripts/references";
import { AssetDropField, DropField } from "../ui/asset-drop-field";
import { registerDropTarget } from "../ui/drag";
import { ColorField } from "../ui/color-field";
import { Dropdown } from "../ui/dropdown";
import { Checkbox, NumberInput, PropertyRow } from "../ui/property-fields";
import { assignable, matches, propertyLabel, reflectedLabel, type ReflectedField } from "./reflected-fields";

type EditorProps = Pick<ReflectedField, "type" | "options" | "range" | "step" | "resource" | "sceneObject"> & {
	label: string;
	alpha?: boolean;
	clearable?: boolean;
	acceptsAsset?: (asset: DraggedAsset) => boolean;
	read: () => unknown;
	write: (value: unknown) => boolean;
};

function EnumEditor(props: EditorProps) {
	const options = props.options?.map(option => ({
		value: String(option.value),
		get label() { return reflectedLabel(props.type + "." + option.name, option.name); },
	})) ?? [];
	return <Dropdown label={props.label} options={options} value={String(props.read())}
		onChange={value => props.write(Number(value))} />;
}

function BooleanEditor(props: EditorProps) {
	return <Show when={props.read() !== undefined} fallback={
		<Dropdown label={props.label} value="" options={[
			{ value: "true", label: t(text.booleanTrue) }, { value: "false", label: t(text.booleanFalse) },
		]} onChange={value => props.write(value === "true")} />
	}>
		<Checkbox label={props.label} checked={props.read() === true} onChange={props.write} />
	</Show>;
}

function StringEditor(props: EditorProps) {
	const displayed = () => String(props.read() ?? "");
	const commit = (value: string) => { if (value !== displayed()) props.write(value); };
	return <input class="editor-detail-input" aria-label={props.label} value={displayed()}
		onChange={event => commit(event.currentTarget.value)} onBlur={event => commit(event.currentTarget.value)} />;
}

const integerType = /^(?:(?:std::)?u?int(?:8|16|32|64)_t|(?:unsigned |signed )?(?:char|short|int|long|long long)|(?:std::)?size_t|unsigned)$/;

function NumericEditor(props: EditorProps) {
	const integer = integerType.test(props.type);
	const write = (value: number) => (!integer || Number.isSafeInteger(value)) && props.write(value);
	const numbers = () => {
		const value = props.read();
		return Array.isArray(value) ? value as number[] : undefined;
	};
	const indices = () => Array.from({ length: numbers()?.length ?? 0 }, (_, index) => index);
	return <Show when={numbers()} fallback={
		<NumberInput label={props.label} range={props.range} step={props.step} preservePrecision={integer || props.type === "double"}
			read={() => props.read() as number | undefined} write={write} />
	}>
		<For each={indices()}>{index =>
			<NumberInput label={props.label + " " + (index + 1)} range={props.range} step={props.step}
				preservePrecision={integer || props.type === "double"} read={() => numbers()?.[index]} write={value => {
					if (integer && !Number.isSafeInteger(value)) return false;
					const next = numbers()!.slice();
					next[index] = value;
					return props.write(next);
				}} />
		}</For>
	</Show>;
}

const vectorAxes = ["x", "y", "z", "w"] as const;
function vectorEditor(length: number, nativeValue: (values: number[]) => unknown): Editor<EditorProps> {
	const axes = vectorAxes.slice(0, length);
	return props => <For each={axes}>{(axis, index) => {
		const valueAt = (axis: typeof vectorAxes[number], index: number) => {
			const vector = props.read() as Partial<Record<typeof vectorAxes[number], number>> | number[] | undefined;
			return Array.isArray(vector) ? vector[index] : vector?.[axis];
		};
		return <div class="editor-vector-axis">
			<span class={`editor-axis-label editor-axis-${axis}`}>{axis.toUpperCase()}</span>
			<NumberInput label={props.label + " " + axis.toUpperCase()} range={props.range} step={props.step}
				read={() => valueAt(axis, index())} write={value => {
					const values = axes.map((key, i) => i === index() ? value : valueAt(key, i) ?? 0);
					const current = props.read();
					return props.write(current && !Array.isArray(current) ? nativeValue(values) : values);
				}} />
		</div>;
	}}</For>;
}

type Rgba = [number, number, number, number];
function ColorEditor(props: EditorProps) {
	return <ColorField label={props.label} alpha={props.alpha ?? true} read={() => {
		const color = props.read();
		if (color instanceof Color) return [color.r, color.g, color.b, color.a];
		return (color as Rgba | undefined) ?? [0, 0, 0, 1];
	}} write={value => props.write(props.read() instanceof Color ? new Color(...value) : [...value])} />;
}

function AssetReferenceEditor(props: EditorProps) {
	const reference = () => {
		const value = props.read();
		return isAssetReference(value) ? value : undefined;
	};
	const resource = props.resource!;
	return <AssetDropField typeLabel={reflectedLabel(resource)} reference={reference()} accepts={entry => {
		const type = assetObjectType(entry, entry.subasset);
		return Boolean(type && assignable(VibeRegistry.find(type), resource) && (props.acceptsAsset?.(entry) ?? true));
	}} onDrop={entry => props.write(draggedAssetReference(entry))}
		onClear={props.clearable === false ? undefined : () => props.write(null)} />;
}

function SceneReferenceEditor(props: EditorProps) {
	const type = props.sceneObject!;
	const label = () => reflectedLabel(type);
	const targetNode = () => {
		hierarchyRevision();
		const value = props.read();
		const node = value instanceof Node ? value : value instanceof Component ? value.getNode() : undefined;
		return node && document().root.contains(node) ? node : undefined;
	};
	function resolve(reference: ScriptReference) {
		if (reference.script || !document().root.contains(reference.node)) return;
		if (assignable(VibeRegistry.find(type), "Node"))
			return reference.component ? undefined : reference.node;
		if (!reference.component) {
			const candidate = matchingComponents(reference.node, type)[0];
			return candidate && referencedComponent(candidate);
		}
		if (assignable(VibeRegistry.find(reference.component), type)) return referencedComponent(reference);
	}
	return <DropField typeLabel={label()} value={targetNode()?.name() || (targetNode() ? t(text.node) : undefined)}
		onLocate={targetNode() ? () => { const node = targetNode(); if (node) locateNode(node); } : undefined}
		onClear={props.clearable === false ? undefined : () => props.write(undefined)}
		register={(node, feedback) => registerDropTarget(node, scriptReferenceFormat, {
			resolve: reference => {
				const value = resolve(reference);
				return value ? { action: "link", run: () => { props.write(value); } } : undefined;
			},
			feedback,
		})} />;
}

const editors = new Map<string, Editor<EditorProps>>([
	["bool", BooleanEditor], ["boolean", BooleanEditor],
	["std::string", StringEditor], ["string", StringEditor],
	["float", NumericEditor], ["double", NumericEditor], ["number", NumericEditor],
	["Vector2", vectorEditor(2, values => new Vector2(values[0], values[1]))],
	["Vector3", vectorEditor(3, values => new Vector3(values[0], values[1], values[2]))],
	["Vector4", vectorEditor(4, values => new Vector4(values[0], values[1], values[2], values[3]))],
	["Color", ColorEditor],
]);

function editorFor(field: Pick<EditorProps, "resource" | "sceneObject" | "options" | "type">) {
	if (field.resource) return AssetReferenceEditor;
	if (field.sceneObject) return SceneReferenceEditor;
	if (field.options) return EnumEditor;
	return editors.get(field.type) ?? (integerType.test(field.type) ? NumericEditor : undefined);
}

export function PropertyEditor(props: EditorProps) {
	const editor = editorFor(props);
	return editor && createComponent(editor, props);
}

export function ReflectedProperties(props: {
	type: string;
	fields: readonly ReflectedField[];
	has?: (name: string) => boolean;
	read: (name: string) => unknown;
	write: (name: string, value: unknown) => boolean;
	acceptsAsset?: (field: ReflectedField, asset: DraggedAsset) => boolean;
	validate?: (name: string, value: unknown, read: (name: string) => unknown) => boolean;
	onEdit?: () => void;
}) {
	const [revision, refresh] = createSignal(0);
	const read = (name: string) => { revision(); return props.read(name); };

	function write(name: string, value: unknown) {
		if (props.validate && !props.validate(name, value, read)) return false;
		if (!props.write(name, value)) return false;
		refresh(value => value + 1);
		props.onEdit?.();
		return true;
	}

	return <For each={props.fields}>{field => {
		if (!editorFor(field)) return;
		const condition = field.meta("EditCondition");
		const alphaWhen = field.meta("AlphaWhen");
		const label = () => propertyLabel(props.type, field);
		const value = createMemo(() => read(field.name));
		const acceptsAsset = (asset: DraggedAsset) => props.acceptsAsset?.(field, asset) ?? true;
		const clearable = field.meta("AssetClear") !== "false";
		const slots = () => {
			const current = value();
			return Array.from({ length: Array.isArray(current) ? current.length : 0 }, (_, slot) => slot);
		};
		return <Show when={(!props.has || props.has(field.name)) && (!condition || matches(condition, props.fields, read))}>
			{field.collection && (field.resource || field.sceneObject) ?
				<For each={slots()}>
					{slot => <PropertyRow label={label() + " " + (slot + 1)}>
						<PropertyEditor {...field} label={label()} read={() => (value() as unknown[])?.[slot]}
							acceptsAsset={acceptsAsset} clearable={clearable} write={item => {
								const next = (value() as unknown[]).slice();
								next[slot] = item;
								return write(field.name, next);
							}} />
					</PropertyRow>}
				</For> :
				<PropertyRow label={label()}>
					<PropertyEditor {...field} label={label()} read={value} write={next => write(field.name, next)}
						acceptsAsset={acceptsAsset} clearable={clearable}
						alpha={!alphaWhen || matches(alphaWhen, props.fields, read)} />
				</PropertyRow>}
		</Show>;
	}}</For>;
}
