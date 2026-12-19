import { TextureInspector } from "./texture-inspector";
import { nativeAssetType } from "../assets/native-assets";
import { t } from "../i18n";
import { text } from "../text";
import { assetReference, type AssetReference } from "../assets/reference";
import { createSignal, For, Show, type JSX } from "solid-js";
import { type AssetEntry, errorMessage, internalAssetPath } from "../assets/database";
import { basename } from "../assets/files";
import { alphaModes, readMaterial } from "../assets/materials";
import { reflectedFields } from "./reflected-fields";
import { PropertyEditor, ReflectedProperties } from "./property-editors";
import { updateProject } from "../project/state";
import { projects } from "../project/store";
import { DetailSection, PropertyRow } from "../ui/property-fields";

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
	const shared = Boolean(internalAssetPath(props.entry.path));
	const source = propertySources.get(props.entry.importer);
	const fields = source ? reflectedFields(source.type, meta => meta("EditAnywhere") === "true") : [];
	const values = () => source?.read(props.entry);

	function parameters() {
		const reference = props.entry.material?.shader;
		const info = reference && projects.assetEntry(reference)?.imported;
		return info?.kind === "shader" ? info.parameters : undefined;
	}

	function save(field: string, value: unknown) {
		const reference = assetReference(props.entry);
		const current = values();
		if (shared || !source || !current) return false;
		try {
			if (field === "shader") delete current.parameters;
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
		<Show when={shared}><span class="editor-hint">{t(text.builtInAssetReadOnly)}</span></Show>
		<Show when={props.entry.error}><span class="editor-error" role="alert">{props.entry.error}</span></Show>
		<Show when={!shared && props.entry.texture} keyed>{settings =>
			<TextureInspector settings={settings} apply={draft => {
				try {
					projects.saveTextureSettings(assetReference(props.entry), draft);
					setError("");
					updateProject();
					props.onSaved();
				} catch (error) {
					setError(errorMessage(error));
				}
			}} />
		}</Show>
		<Show when={custom && props.entry.nativeAsset} fallback={<Show when={values()} fallback={<Show when={!shared && !props.entry.error && !props.entry.texture}>
			<span class="editor-hint">{t(text.thisAssetHasNoEditableProperties)}</span>
		</Show>}>{data =>
			<div {...({ disabled: shared } as JSX.IntrinsicElements["div"])}>
				<ReflectedProperties type={source!.type} fields={fields} has={name => Object.hasOwn(data(), name)}
					read={name => data()[name]} write={save} />
				<For each={parameters()}>{({ name, defaultValue }) =>
					<PropertyRow label={name}>
						<PropertyEditor label={name} type={defaultValue === null ? "Texture2D" : "float"}
							resource={defaultValue === null ? "Texture2D" : undefined}
							read={() => {
								const value = props.entry.material?.parameters?.[name];
								if (defaultValue === null) return typeof value === "string" ? value : null;
								return typeof value === "number" ? value : defaultValue;
							}} write={value => save("parameters", { ...props.entry.material?.parameters, [name]: value })} />
					</PropertyRow>}
				</For>
			</div>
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
