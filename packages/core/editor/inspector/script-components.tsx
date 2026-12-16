import { t } from "../i18n";
import { text } from "../text";
import { assetReference } from "../assets/reference";
import { projects } from "../project/store";
import { createMemo, createSignal, For, Show, type JSX } from "solid-js";
import { assets } from "../project/state";
import type { SceneReferences } from "../scene/scene-references";
import { document, hierarchy, inspected, locateNode, runtimeDocument } from "../scene/editor-scene";
import { playback } from "../scene/play";
import { DropField } from "../ui/asset-drop-field";
import { Dropdown } from "../ui/dropdown";
import { registerDropTarget } from "../ui/drag";
import { scriptReferenceFormat } from "../scripts/reference-drag";
import { matchingComponents, referencedComponent, sameScriptType, type ScriptFieldValue, type ScriptReference } from "../scripts/references";
import { equalScriptValues, matchesScriptValue, type ScriptAttachment, type ScriptProperty, type ScriptValue } from "../scripts/schema";
import { ComponentReferenceDrag } from "./component-reference-drag";
import { PropertyEditor } from "./property-editors";
import { DetailSection, PropertyRow } from "../ui/property-fields";
import { observeField } from "./script-field";

function ScriptField(props: {
	field: ScriptProperty;
	read: () => ScriptValue | undefined;
	write: (value: ScriptValue) => boolean;
}) {
	const { field } = props;
	const range = field.min === undefined && field.max === undefined ? undefined :
		[field.min ?? -Infinity, field.max ?? Infinity] as const;
	return <PropertyEditor type={field.type} label={field.label} range={range} step={field.step}
		read={props.read} write={value => matchesScriptValue(field.type, value) && props.write(value)} />;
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
		hierarchy().references.track();
		const reference = props.read();
		if (!reference || typeof reference !== "object" || Array.isArray(reference)) return;
		if (!reference.component && !reference.script && (props.field.kind !== "native" || props.field.type !== "Node")) return;
		if (reference.component && !referencedComponent(reference)) return;
		return compatible(reference);
	}, undefined, { equals: false });
	const locate = () => {
		const reference = value();
		if (reference) locateNode(reference.node);
	};
	return <>
		<DropField typeLabel={label()} value={value() ? value()!.node.name() || t(text.node) : undefined}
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
	const [changed, refresh] = createSignal<void>(undefined, { equals: false });
	const scripts = () => {
		inspected()?.scripts.track();
		return [...props.resources.scripts(props.node)];
	};

	function remove(attachment: ScriptAttachment) {
		if (!props.resources.removeScript(props.node, attachment)) return;
		inspected()?.scripts.emit();
		props.onEdit();
	}

	return <For each={scripts()}>{attachment => {
		const entry = () => { assets(); return projects.scriptAsset(attachment.script); };
		const component = () => {
			const info = entry()?.imported;
			return info?.kind === "script" ? info.components.find(item => item.id === attachment.component) : undefined;
		};

		function stored(field: ScriptProperty) {
			changed();
			return Object.hasOwn(attachment.values, field.name) ? attachment.values[field.name] : undefined;
		}

		const instance = createMemo(() => playback()?.session.scriptFor(attachment));
		function read(field: ScriptProperty, live: unknown): ScriptValue | undefined {
			if (instance()) {
				if (matchesScriptValue(field.type, live)) return live;
				if (live instanceof Vector2) return [live.x, live.y];
				if (live instanceof Vector3) return [live.x, live.y, live.z];
				if (live instanceof Vector4) return [live.x, live.y, live.z, live.w];
				if (live instanceof Color) return [live.r, live.g, live.b, live.a];
			}
			const value = stored(field);
			return matchesScriptValue(field.type, value) ? value : field.default;
		}

		function apply(field: ScriptProperty) {
			const game = playback()?.session;
			const instance = game?.scriptFor(attachment);
			const definition = component();
			if (game && instance && definition) {
				const values = props.resources.scriptFields(game.root, attachment, definition, game.scriptFor);
				Reflect.set(instance, field.name, values[field.name]);
			}
			refresh();
			props.onEdit();
		}

		function write(field: ScriptProperty, value: ScriptFieldValue) {
			if (field.readOnly || (field.kind === "value" && !matchesScriptValue(field.type, value))) return false;
			const saved = value !== null && !equalScriptValues(value, field.default) ? value : undefined;
			if (!runtimeDocument() && equalScriptValues(stored(field), saved)) return true;
			const values = { ...attachment.values };
			if (saved === undefined) delete values[field.name];
			else Object.defineProperty(values, field.name, { value: saved, enumerable: true, configurable: true });
			attachment.values = values;
			apply(field);
			return true;
		}

		function reset(field: ScriptProperty) {
			if (field.readOnly || !Object.hasOwn(attachment.values, field.name)) return;
			delete attachment.values[field.name];
			apply(field);
		}

		return <DetailSection title={component()?.label ?? attachment.component}
			action={<ComponentReferenceDrag label={component()?.label ?? attachment.component} reference={() => ({ node: props.node, script: attachment })} />}>
			<span class="editor-hint">{entry()?.path ?? attachment.script}</span>
			<Show when={component()} keyed fallback={<span class="editor-error" role="alert">
				{entry()?.error ?? (entry() ? t(text.registeredComponentMissing) : t(text.scriptAssetMissing))}
			</span>}>
				{definition => <For each={definition.properties}>{field => {
					const live = createMemo(() => {
						const script = instance();
						return script && observeField(script, field.name);
					});
					return <div {...({ disabled: field.readOnly && field.kind === "value" } as JSX.IntrinsicElements["div"])}>
						<PropertyRow label={field.label}>
							{field.kind === "value"
								? <ScriptField field={field} read={() => read(field, live()?.())} write={value => write(field, value)} />
								: <ScriptReferenceField field={field} resources={props.resources}
									read={() => {
										const access = live();
										return access ? playback()?.session.referenceFor(access()) : stored(field);
									}} write={value => write(field, value)} />}
							<Show when={field.kind === "value" && stored(field) !== undefined && !field.readOnly}>
								<button title={t(text.resetScriptProperty)} aria-label={t(text.resetScriptProperty)}
									onClick={() => reset(field)}>↺</button>
							</Show>
						</PropertyRow>
						<Show when={field.description}><span class="editor-hint">{field.description}</span></Show>
					</div>;
				}}</For>}
			</Show>
			<button disabled={Boolean(runtimeDocument())} onClick={() => remove(attachment)}>{t(text.removeScriptComponent)}</button>
		</DetailSection>;
	}}</For>;
}
