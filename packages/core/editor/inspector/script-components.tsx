import { t } from "../i18n";
import { assetReference } from "../assets/reference";
import { projects } from "../project/store";
import { createMemo, createSignal, For, Show, type JSX } from "solid-js";
import { assets } from "../project/state";
import type { SceneReferences } from "../scene/scene-references";
import { document, hierarchyRevision, locateNode, transformRevision } from "../scene/editor-scene";
import { DropField } from "../ui/asset-drop-field";
import { Dropdown } from "../ui/dropdown";
import { registerDropTarget } from "../ui/drag";
import { scriptReferenceFormat } from "../scripts/reference-drag";
import { matchingComponents, referencedComponent, sameScriptType, type ScriptFieldValue, type ScriptReference } from "../scripts/references";
import { equalScriptValues, matchesScriptValue, vectorLengths, type ScriptAttachment, type ScriptProperty, type ScriptValue } from "../scripts/schema";
import { ComponentReferenceDrag } from "./component-reference-drag";
import { ColorField } from "../ui/color-field";
import { DetailSection, NumberInput, PropertyRow } from "../ui/property-fields";

function ScriptField(props: {
	field: ScriptProperty;
	read: () => ScriptValue | undefined;
	write: (value: ScriptValue) => boolean;
}) {
	const { field } = props;
	const range = field.min === undefined && field.max === undefined ? undefined :
		[field.min ?? -Infinity, field.max ?? Infinity] as const;
	const label = () => field.label;
	const vector = () => props.read() as number[] | undefined;
	switch (field.type) {
	case "boolean":
		return <Dropdown label={label()} value={props.read() === undefined ? "" : String(props.read())}
			options={[{ value: "true", label: t("booleanTrue") }, { value: "false", label: t("booleanFalse") }]}
			onChange={value => props.write(value === "true")} />;
	case "number":
		return <NumberInput label={label()} range={range} step={field.step}
			read={() => props.read() as number | undefined} write={props.write} />;
	case "string": {
		const commit = (value: string) => { if (value !== (props.read() ?? "")) props.write(value); };
		return <input class="editor-detail-input" aria-label={label()} value={props.read() as string | undefined ?? ""}
			onChange={event => commit(event.currentTarget.value)} />;
	}
	case "Color":
		return <ColorField label={label()} alpha read={() => (vector() ?? [0, 0, 0, 1]) as [number, number, number, number]}
			write={value => props.write([...value])} />;
	default: {
		const axes = ["X", "Y", "Z", "W"].slice(0, vectorLengths[field.type]);
		return <For each={axes}>{(axis, index) => (
			<div class="editor-vector-axis">
				<span class={"editor-axis-label editor-axis-" + axis.toLowerCase()}>{axis}</span>
				<NumberInput label={label() + " " + axis} range={range} step={field.step} read={() => vector()?.[index()]}
					write={value => {
						const next = vector()?.slice() ?? axes.map(() => 0);
						next[index()] = value;
						return props.write(next);
					}} />
			</div>
		)}</For>;
	}
	}
}

function ScriptReferenceField(props: {
	field: ScriptProperty;
	resources: SceneReferences;
	read: () => ScriptFieldValue | undefined;
	write: (value: ScriptFieldValue) => boolean;
}) {
	const root = () => document().root;
	const label = () => props.field.type;
	const sameType = (attachment: ScriptAttachment) => {
		const expected = props.field.scriptType;
		if (!expected) return false;
		if (sameScriptType(attachment, expected)) return true;
		const entry = projects.scriptAsset(attachment.script);
		return entry && sameScriptType({ ...attachment, script: assetReference(entry) }, expected);
	};
	function candidates(node: Node): ScriptReference[] {
		if (props.field.kind === "script")
			return props.resources.scripts(node).filter(sameType).map((script, occurrence) => ({ node, script, occurrence }));
		return matchingComponents(node, props.field.type);
	}
	const key = (reference: ScriptReference) => (reference.component ?? reference.script?.component) + ":" + (reference.occurrence ?? 0);
	const optionLabel = (reference: ScriptReference) => {
		const name = reference.script ? label() : reference.component!;
		return name + (reference.occurrence ? " #" + (reference.occurrence + 1) : "");
	};
	function compatible(reference: ScriptReference) {
		if (!root().contains(reference.node)) return;
		if (props.field.kind === "native" && props.field.type === "Node")
			return reference.component || reference.script ? undefined : reference;
		const options = candidates(reference.node);
		if (reference.script) return options.find(candidate => candidate.script === reference.script);
		if (reference.component) return options.find(candidate => candidate.component && key(candidate) === key(reference));
		return options[0];
	}
	const value = createMemo(() => {
		hierarchyRevision();
		transformRevision();
		const reference = props.read();
		if (!reference || typeof reference !== "object" || Array.isArray(reference)) return;
		if (!reference.component && !reference.script && (props.field.kind !== "native" || props.field.type !== "Node")) return;
		if (reference.component && !referencedComponent(reference)) return;
		return compatible(reference);
	});
	const locate = () => {
		const reference = value();
		if (reference) locateNode(reference.node);
	};
	return <>
		<DropField typeLabel={label()} value={value() ? value()!.node.name() || t("node") : undefined}
			onLocate={value() ? locate : undefined}
			register={(node, feedback) => registerDropTarget(node, scriptReferenceFormat, {
				resolve: reference => {
					const match = !props.field.readOnly && compatible(reference);
					return match ? { action: "link", run: () => { props.write(match); } } : undefined;
				},
				feedback,
			})}
			onClear={props.field.readOnly ? undefined : () => props.write(null)} />
		<Show when={value()?.component || value()?.script}>
			<Dropdown label={props.field.label} value={key(value()!)}
				options={candidates(value()!.node).map(reference => ({
					value: key(reference), label: optionLabel(reference), disabled: props.field.readOnly,
				}))}
				onChange={selected => {
					const reference = candidates(value()!.node).find(item => key(item) === selected);
					if (reference) props.write(reference);
				}} />
		</Show>
	</>;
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

		function stored(field: ScriptProperty) {
			revision();
			return Object.hasOwn(attachment.values, field.name) ? attachment.values[field.name] : undefined;
		}

		function read(field: ScriptProperty): ScriptValue | undefined {
			const value = stored(field);
			return matchesScriptValue(field.type, value) ? value : field.default;
		}

		function write(field: ScriptProperty, value: ScriptFieldValue) {
			if (field.readOnly || (field.kind === "value" && !matchesScriptValue(field.type, value))) return false;
			const saved = value !== null && !equalScriptValues(value, field.default) ? value : undefined;
			if (equalScriptValues(stored(field), saved)) return true;
			const values = { ...attachment.values };
			if (saved === undefined) delete values[field.name];
			else Object.defineProperty(values, field.name, { value: saved, enumerable: true, configurable: true });
			attachment.values = values;
			refresh(current => current + 1);
			props.onEdit();
			return true;
		}

		function reset(field: ScriptProperty) {
			if (field.readOnly || !Object.hasOwn(attachment.values, field.name)) return;
			delete attachment.values[field.name];
			refresh(current => current + 1);
			props.onEdit();
		}

		return <DetailSection title={component()?.label ?? attachment.component}
			action={<ComponentReferenceDrag label={component()?.label ?? attachment.component} reference={() => ({ node: props.node, script: attachment })} />}>
			<span class="editor-hint">{entry()?.path ?? attachment.script}</span>
			<Show when={component()} keyed fallback={<span class="editor-error" role="alert">
				{entry()?.error ?? (entry() ? t("registeredComponentMissing") : t("scriptAssetMissing"))}
			</span>}>
				{definition => <For each={definition.properties}>{field =>
					<div {...({ disabled: field.readOnly && field.kind === "value" } as JSX.IntrinsicElements["div"])}>
						<PropertyRow label={field.label}>
							{field.kind === "value"
								? <ScriptField field={field} read={() => read(field)} write={value => write(field, value)} />
								: <ScriptReferenceField field={field} resources={props.resources}
									read={() => stored(field)} write={value => write(field, value)} />}
							<Show when={field.kind === "value" && stored(field) !== undefined && !field.readOnly}>
								<button title={t("resetScriptProperty")} aria-label={t("resetScriptProperty")}
									onClick={() => reset(field)}>↺</button>
							</Show>
						</PropertyRow>
						<Show when={field.description}><span class="editor-hint">{field.description}</span></Show>
					</div>
				}</For>}
			</Show>
			<button onClick={() => remove(attachment)}>{t("removeScriptComponent")}</button>
		</DetailSection>;
	}}</For>;
}
