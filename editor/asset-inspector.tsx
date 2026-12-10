import { createSignal, For, Show } from "solid-js";
import { type AssetEntry, errorMessage } from "./assets/database";
import { basename } from "./assets/files";
import { alphaModes, readMaterial } from "./assets/materials";
import { referenceLabel } from "./inspector";
import { updateProject } from "./project";
import { projects } from "./project-store";
import { AssetDropField } from "./ui/asset-drop-field";
import { ColorField } from "./ui/color-field";
import { Dropdown } from "./ui/dropdown";
import { BooleanField, DetailSection, NumberInput, PropertyRow } from "./ui/property-fields";

type Values = Record<string, unknown>;
type ColorValue = [number, number, number, number];

interface ReflectedField {
	name: string;
	type: string;
	meta: (key: string) => string;
	owner: string;
	options?: { name: string; value: number }[];
	resource?: string;
}

function baseClass(type: VibeClassInfo) {
	return type.superName ? VibeRegistry.find(type.superName) : undefined;
}

function assignable(type: VibeClassInfo | undefined, base: string) {
	for (let current = type; current; current = baseClass(current)) {
		if (current.name === base || current.superName === base) return true;
	}
	return false;
}

function reflectedFields(type: string) {
	const fields: ReflectedField[] = [];
	const names = new Set<string>();
	for (let current = VibeRegistry.find(type); current; current = baseClass(current)) {
		for (let index = 0; index < current.propertyCount; index++) {
			const name = current.propertyName(index);
			if (names.has(name)) continue;
			names.add(name);
			const owner = current;
			const meta = (key: string) => owner.propertyMeta(index, key);
			if (meta("EditAnywhere") !== "true") continue;
			const type = current.propertyType(index);
			const typeClass = current.propertyTypeClass(index);
			const enumNames = VibeRegistry.enumNames(type);
			const enumValues = enumNames.length ? VibeRegistry.enumValues(type) : [];
			fields.push({
				name, type, meta, owner: current.name,
				options: enumNames.length ? enumNames.map((name, i) => ({ name, value: enumValues[i] })) : undefined,
				resource: assignable(typeClass, "Resource") ? typeClass?.name : undefined,
			});
		}
	}
	return fields;
}

interface AssetEditor {
	type: string;
	read(entry: AssetEntry): Values | undefined;
	save(guid: string, values: Values): void;
}

const editors: ReadonlyMap<string, AssetEditor> = new Map([
	["MaterialImporter", {
		type: "StandardMaterial",
		read: ({ material }) => material && { ...material, alphaMode: alphaModes.indexOf(material.alphaMode) },
		save: (guid, values) => projects.saveMaterial(guid,
			readMaterial({ ...values, alphaMode: alphaModes[Number(values.alphaMode)] })),
	}],
]);

const resourceTypes: Readonly<Record<string, string>> = { texture: "Texture2D", mesh: "Mesh" };

const labels: Readonly<Record<string, string>> = {
	"StandardMaterial.baseColor": "基础颜色",
	"StandardMaterial.baseColorTexture": "基础贴图",
	"StandardMaterial.alphaMode": "表面",
	"StandardMaterial.alphaCutoff": "裁剪阈值",
	"Material.doubleSided": "双面渲染",
	"AlphaMode.Opaque": "不透明",
	"AlphaMode.Mask": "裁剪",
	"AlphaMode.Blend": "混合",
};

function matches(condition: string, fields: readonly ReflectedField[], values: Values) {
	const [name, expected] = condition.split("=");
	const option = fields.find(field => field.name === name)?.options?.find(option => option.name === expected);
	return option ? values[name] === option.value : String(values[name]) === expected;
}

function Field(props: {
	field: ReflectedField;
	label: string;
	alpha: boolean;
	read: () => unknown;
	write: (value: unknown) => boolean;
}) {
	const { field, label, read, write } = props;
	if (field.options) {
		const options = field.options.map(option => ({
			value: String(option.value), label: labels[field.type + "." + option.name] ?? option.name,
		}));
		return <PropertyRow label={label}><Dropdown label={label} value={String(read())}
			options={options} onChange={value => write(Number(value))} /></PropertyRow>;
	}
	if (field.resource) {
		const guid = () => typeof read() === "string" ? read() as string : undefined;
		return <PropertyRow label={label}>
			<AssetDropField typeLabel={field.resource} value={guid() ? referenceLabel(guid()!) : undefined}
				title={guid()} accepts={entry => {
					const type = editors.get(entry.importer)?.type ?? (entry.imported && resourceTypes[entry.imported.kind]);
					return Boolean(type && assignable(VibeRegistry.find(type), field.resource!));
				}}
				onDrop={entry => { if (entry.guid) write(entry.guid); }} onClear={() => write(null)} />
		</PropertyRow>;
	}
	if (field.type === "Color") return <ColorField label={label} alpha={props.alpha}
		read={() => read() as ColorValue} write={write} />;
	if (field.type === "bool") return <BooleanField label={label} checked={Boolean(read())} onChange={write} />;
	if (field.type === "float" && typeof read() === "number") {
		const min = Number(field.meta("ClampMin") || -Infinity);
		const max = Number(field.meta("ClampMax") || Infinity);
		return <PropertyRow label={label}><NumberInput label={label} read={() => Number(read())}
			write={value => value >= min && value <= max && write(value)} /></PropertyRow>;
	}
	if (typeof read() === "string") {
		const commit = (value: string) => { if (value !== read()) write(value); };
		return <PropertyRow label={label}><input class="editor-detail-input" aria-label={label} value={String(read())}
			onChange={event => commit(event.currentTarget.value)} onBlur={event => commit(event.currentTarget.value)} /></PropertyRow>;
	}
}

export function AssetInspector(props: { entry: AssetEntry; onSaved: () => void }) {
	const [error, setError] = createSignal("");
	const editor = editors.get(props.entry.importer);
	const fields = editor ? reflectedFields(editor.type) : [];
	const values = () => editor?.read(props.entry);

	function save(field: string, value: unknown) {
		const guid = props.entry.guid;
		const current = values();
		if (!editor || !guid || !current) return false;
		try {
			editor.save(guid, { ...current, [field]: value });
			setError("");
			updateProject();
			props.onSaved();
			return true;
		} catch (error) {
			setError(errorMessage(error));
			return false;
		}
	}
	return <DetailSection title={basename(props.entry.path)}>
		<Show when={props.entry.error}><span class="editor-error" role="alert">{props.entry.error}</span></Show>
		<Show when={values()} fallback={<Show when={!props.entry.error}>
			<span class="editor-hint">此资源没有可编辑属性</span>
		</Show>}>{data => (
			<For each={fields}>{field => (
				<Show when={Object.hasOwn(data(), field.name) &&
					(!field.meta("EditCondition") || matches(field.meta("EditCondition"), fields, data()))}>
					<Field field={field} label={labels[editor?.type + "." + field.name] ?? labels[field.owner + "." + field.name] ?? field.name}
						alpha={!field.meta("AlphaWhen") || matches(field.meta("AlphaWhen"), fields, data())}
						read={() => data()[field.name]} write={value => save(field.name, value)} />
				</Show>
			)}</For>
		)}</Show>
		<Show when={error()}><span class="editor-error" role="alert">{error()}</span></Show>
	</DetailSection>;
}
