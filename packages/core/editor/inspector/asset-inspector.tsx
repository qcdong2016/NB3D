import { nativeAssetType } from "../assets/native-assets";
import { t } from "../i18n";
import { text } from "../text";
import { assetReference, type AssetReference } from "../assets/reference";
import { createSignal, Show } from "solid-js";
import { type AssetEntry, errorMessage } from "../assets/database";
import { basename } from "../assets/files";
import { alphaModes, readMaterial } from "../assets/materials";
import { reflectedFields } from "./reflected-fields";
import { ReflectedProperties } from "./property-editors";
import { updateProject } from "../project/state";
import { projects } from "../project/store";
import { DetailSection } from "../ui/property-fields";

type Values = Record<string, unknown>;

interface AssetPropertySource {
	type: string;
	read(entry: AssetEntry): Values | undefined;
	save(reference: AssetReference, values: Values): void;
}

const propertySources: ReadonlyMap<string, AssetPropertySource> = new Map([
	["MaterialImporter", {
		type: "StandardMaterial",
		read: ({ material }) => material && { ...material, alphaMode: alphaModes.indexOf(material.alphaMode) },
		save: (guid, values) => projects.saveMaterial(guid,
			readMaterial({ ...values, alphaMode: alphaModes[Number(values.alphaMode)] })),
	}],
]);

export function AssetInspector(props: { entry: AssetEntry; onSaved: () => void }) {
	const [error, setError] = createSignal("");
	const custom = nativeAssetType(props.entry.path);
	const source = propertySources.get(props.entry.importer);
	const fields = source ? reflectedFields(source.type, meta => meta("EditAnywhere") === "true") : [];
	const values = () => source?.read(props.entry);

	function save(field: string, value: unknown) {
		const reference = assetReference(props.entry);
		const current = values();
		if (!source || !current) return false;
		try {
			source.save(reference, { ...current, [field]: value });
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
		<Show when={custom && props.entry.nativeAsset} fallback={<Show when={values()} fallback={<Show when={!props.entry.error}>
			<span class="editor-hint">{t(text.thisAssetHasNoEditableProperties)}</span>
		</Show>}>{data =>
			<ReflectedProperties type={source!.type} fields={fields} has={name => Object.hasOwn(data(), name)}
				read={name => data()[name]} write={save} />
		}</Show>}>
			{custom && custom.inspect({ get entry() { return props.entry; }, save(value) {
				try {
					projects.saveNativeAsset(assetReference(props.entry), value, props.entry.nativeHash!);
					setError("");
					updateProject();
					props.onSaved();
					return true;
				} catch (error) {
					setError(errorMessage(error));
					return false;
				}
			} })}
		</Show>
		<Show when={error()}><span class="editor-error" role="alert">{error()}</span></Show>
	</DetailSection>;
}
