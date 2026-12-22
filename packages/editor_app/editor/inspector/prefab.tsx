import { createSignal, For, Show } from "solid-js";
import { t } from "../i18n";
import { text } from "../text";
import { projects } from "../project/store";
import { document, editor, reportSceneError } from "../scene/editor-scene";
import { documentKind } from "../scene/scene-document";
import type { ObjectId, PrefabLink } from "../scene/prefab";
import { DetailSection } from "../ui/property-fields";

export function PrefabInspector(props: { link: PrefabLink }) {
	const link = props.link;
	const path = projects.assetPath(link.instance.source);
	const editable = documentKind(path) === "prefab";
	const [details, setDetails] = createSignal<ReturnType<typeof projects.prefabOverrides>>();
	function refresh() {
		const current = document();
		try { setDetails(projects.prefabOverrides(current.root, current.resources, link)); }
		catch (error) { reportSceneError(error); }
	}
	function label(id: ObjectId) {
		const object = link.base.get(id);
		if (!object) return id;
		if (!("node" in object)) return object.name || id;
		const node = link.base.get(object.node);
		return (node && "name" in node && node.name ? node.name + " / " : "") + object.type;
	}
	return <DetailSection title={path || link.instance.source}>
		<div class="prefab-actions">
			<Show when={editable}><button onClick={() => editor.openDocument(path)}>{t(text.openPrefab)}</button></Show>
			<button onClick={refresh}>{t(text.prefabOverrides)}</button>
		</div>
		<Show when={details()} keyed>{item => <>
			<For each={item.overrides}>{change => <>
				<span class="prefab-field">{label(change.target)} · {change.key ?? change.field}</span>
				<div class="prefab-actions">
					<button onClick={() => editor.rebuildPrefabs({ kind: "revert", link, change })}>{t(text.revertPrefab)}</button>
					<Show when={editable}><button onClick={() => editor.rebuildPrefabs({ kind: "apply", link, change })}>{t(text.applyPrefab)}</button></Show>
				</div>
			</>}</For>
			<For each={item.labels}>{name => <span class="prefab-field">＋ {name}</span>}</For>
			<For each={item.removed}>{removed => <>
				<span class="prefab-field">{t(text.prefabRemoved)} · {label(removed)}</span>
				<button onClick={() => editor.rebuildPrefabs({ kind: "revert", link, removed })}>{t(text.revertPrefab)}</button>
			</>}</For>
			<Show when={!item.bulk && !item.overrides?.length}><span class="editor-hint">{t(text.noOverrides)}</span></Show>
			<Show when={item.bulk}>
				<button onClick={() => editor.rebuildPrefabs({ kind: "revert", link })}>{t(text.revertPrefabChanges)}</button>
				<Show when={editable}>
					<button onClick={() => editor.rebuildPrefabs({ kind: "apply", link })}>{t(text.applyPrefabChanges)}</button>
				</Show>
			</Show>
		</>}</Show>
	</DetailSection>;
}
