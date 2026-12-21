import { For, Show, type JSX } from "solid-js";
import { registerAssetInspector } from "../../../editor_app/editor/inspector/asset-inspector";
import { PropertyEditor, ReflectedProperties } from "../../../editor_app/editor/inspector/property-editors";
import { reflectedFields } from "../../../editor_app/editor/inspector/reflected-fields";
import { projects } from "../../../editor_app/editor/project/store";
import { PropertyRow } from "../../../editor_app/editor/ui/property-fields";
import { alphaModes, readMaterial } from "../assets/materials";

registerAssetInspector("MaterialImporter", props => {
	const fields = reflectedFields("StandardMaterial", meta => meta("EditAnywhere") === "true");
	function values(): Record<string, unknown> | undefined {
		const material = props.entry.material;
		return material && { ...material, alphaMode: alphaModes.indexOf(material.alphaMode) };
	}

	function parameters() {
		const reference = props.entry.material?.shader;
		const info = reference && projects.assetEntry(reference)?.imported;
		return info?.kind === "shader" ? info.parameters : undefined;
	}

	function save(field: string, value: unknown) {
		const current = values();
		if (!current) return false;
		if (field === "shader") delete current.parameters;
		current[field] = value;
		return props.save(reference => projects.saveMaterial(reference,
			readMaterial({ ...current, alphaMode: alphaModes[Number(current.alphaMode)] })));
	}

	return <Show when={values()}>{data =>
		<div {...({ disabled: props.shared } as JSX.IntrinsicElements["div"])}>
			<ReflectedProperties type="StandardMaterial" fields={fields} has={name => Object.hasOwn(data(), name)}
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
	}</Show>;
});
