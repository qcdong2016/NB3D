import { t } from "../i18n";
import { projects } from "../project/store";
import { createSignal, For, Show } from "solid-js";
import { assets } from "../project/state";
import type { SceneReferences } from "../scene/scene-references";
import type { ScriptAttachment, ScriptProperty, ScriptValue } from "../scripts/schema";
import { BooleanField, DetailSection, NumberInput, PropertyRow } from "../ui/property-fields";

function ScriptField(props: { field: ScriptProperty; read: () => ScriptValue; write: (value: ScriptValue) => boolean }) {
	const label = () => props.field.label;
	const commitText = (value: string) => { if (value !== props.read()) props.write(value); };
	switch (typeof props.field.default) {
	case "boolean":
		return <BooleanField label={label()} checked={Boolean(props.read())} onChange={props.write} />;
	case "number":
		return <PropertyRow label={label()}><NumberInput label={label()} read={() => Number(props.read())} write={props.write} /></PropertyRow>;
	default:
		return <PropertyRow label={label()}><input class="editor-detail-input" aria-label={label()} value={String(props.read())}
			onChange={event => commitText(event.currentTarget.value)} onBlur={event => commitText(event.currentTarget.value)} /></PropertyRow>;
	}
}

export function ScriptComponents(props: { node: Node; resources: SceneReferences; onEdit: () => void }) {
	const [revision, refresh] = createSignal(0);
	const scripts = () => {
		revision();
		return [...props.resources.scripts(props.node)];
	};

	function remove(attachment: ScriptAttachment) {
		if (!props.resources.removeScript(props.node, attachment)) return;
		refresh(value => value + 1);
		props.onEdit();
	}

	return <For each={scripts()}>{attachment => {
		const entry = () => { assets(); return projects.scriptAsset(attachment.script); };
		const component = () => {
			const info = entry()?.imported;
			return info?.kind === "script" ? info.components.find(item => item.id === attachment.component) : undefined;
		};

		function read(field: ScriptProperty) {
			revision();
			const value = Object.hasOwn(attachment.values, field.name) ? attachment.values[field.name] : undefined;
			return value !== undefined && typeof value === typeof field.default ? value : field.default;
		}

		function write(field: ScriptProperty, value: ScriptValue) {
			if (typeof value !== typeof field.default || (typeof value === "number" && !Number.isFinite(value))) return false;
			if (value === read(field)) return true;
			attachment.values = { ...attachment.values, [field.name]: value };
			refresh(current => current + 1);
			props.onEdit();
			return true;
		}

		return <DetailSection title={component()?.label ?? attachment.component}>
			<span class="editor-hint">{entry()?.path ?? attachment.script}</span>
			<Show when={component()} keyed fallback={<span class="editor-error" role="alert">
				{entry()?.error ?? (entry() ? t("registeredComponentMissing") : t("scriptAssetMissing"))}
			</span>}>
				{definition => <For each={definition.properties}>{field =>
					<ScriptField field={field} read={() => read(field)} write={value => write(field, value)} />
				}</For>}
			</Show>
			<button onClick={() => remove(attachment)}>{t("removeScriptComponent")}</button>
		</DetailSection>;
	}}</For>;
}
