import { draggedAssetReference } from "../assets/drag";
import { t } from "../i18n";
import { assetReference, isAssetReference, type AssetReference } from "../assets/reference";
import { createSignal, For, Show } from "solid-js";
import { type AssetEntry, errorMessage } from "../assets/database";
import { basename } from "../assets/files";
import { alphaModes, readMaterial } from "../assets/materials";
import { referenceLabel } from "./sections";
import { assignable, reflectedLabel, matches, propertyLabel, reflectedFields, type ReflectedField } from "./reflected-fields";
import { updateProject } from "../project/state";
import { projects } from "../project/store";
import { AssetDropField } from "../ui/asset-drop-field";
import { ColorField } from "../ui/color-field";
import { Dropdown } from "../ui/dropdown";
import { BooleanField, DetailSection, NumberInput, PropertyRow } from "../ui/property-fields";

type Values = Record<string, unknown>;
type ColorValue = [number, number, number, number];

interface AssetEditor {
	type: string;
	read(entry: AssetEntry): Values | undefined;
	save(reference: AssetReference, values: Values): void;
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

function Field(props: {
	field: ReflectedField;
	label: string;
	alpha: boolean;
	read: () => unknown;
	write: (value: unknown) => boolean;
}) {
	const { field, read, write } = props;
	if (field.options) {
		const options = field.options.map(option => ({
			value: String(option.value), get label() { return reflectedLabel(field.type + "." + option.name, option.name); },
		}));
		return <PropertyRow label={props.label}><Dropdown label={props.label} value={String(read())}
			options={options} onChange={value => write(Number(value))} /></PropertyRow>;
	}
	if (field.resource) {
		const reference = () => { const value = read(); return isAssetReference(value) ? value : undefined; };
		return <PropertyRow label={props.label}>
			<AssetDropField typeLabel={reflectedLabel(field.resource)} value={reference() ? referenceLabel(reference()!) : undefined}
				title={reference()} accepts={entry => {
					const type = entry.subasset?.kind === "texture" ? "Texture2D" : entry.subasset ? undefined :
						editors.get(entry.importer)?.type ?? (entry.imported && resourceTypes[entry.imported.kind]);
					return Boolean(type && assignable(VibeRegistry.find(type), field.resource!));
				}}
				onDrop={entry => { const resource = draggedAssetReference(entry); if (resource) write(resource); }} onClear={() => write(null)} />
		</PropertyRow>;
	}
	if (field.type === "Color") return <ColorField label={props.label} alpha={props.alpha}
		read={() => read() as ColorValue} write={write} />;
	if (field.type === "bool") return <BooleanField label={props.label} checked={Boolean(read())} onChange={write} />;
	if (field.type === "float" && typeof read() === "number") {
		return <PropertyRow label={props.label}><NumberInput label={props.label} read={() => Number(read())}
			range={field.range} step={field.step} write={write} /></PropertyRow>;
	}
	if (typeof read() === "string") {
		const commit = (value: string) => { if (value !== read()) write(value); };
		return <PropertyRow label={props.label}><input class="editor-detail-input" aria-label={props.label} value={String(read())}
			onChange={event => commit(event.currentTarget.value)} onBlur={event => commit(event.currentTarget.value)} /></PropertyRow>;
	}
}

export function AssetInspector(props: { entry: AssetEntry; onSaved: () => void }) {
	const [error, setError] = createSignal("");
	const editor = editors.get(props.entry.importer);
	const fields = editor ? reflectedFields(editor.type, meta => meta("EditAnywhere") === "true") : [];
	const values = () => editor?.read(props.entry);

	function save(field: string, value: unknown) {
		const reference = assetReference(props.entry);
		const current = values();
		if (!editor || !current) return false;
		try {
			editor.save(reference, { ...current, [field]: value });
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
			<span class="editor-hint">{t("thisAssetHasNoEditableProperties")}</span>
		</Show>}>{data => (
			<For each={fields}>{field => (
				<Show when={Object.hasOwn(data(), field.name) &&
					(!field.meta("EditCondition") || matches(field.meta("EditCondition"), fields, name => data()[name]))}>
					<Field field={field} label={propertyLabel(editor!.type, field)}
						alpha={!field.meta("AlphaWhen") || matches(field.meta("AlphaWhen"), fields, name => data()[name])}
						read={() => data()[field.name]} write={value => save(field.name, value)} />
				</Show>
			)}</For>
		)}</Show>
		<Show when={error()}><span class="editor-error" role="alert">{error()}</span></Show>
	</DetailSection>;
}
