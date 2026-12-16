import { t, type Message } from "../i18n";
import { text } from "../text";
import { DragData } from "../ui/drag";
import { scriptReferenceFormat } from "../scripts/reference-drag";
import { reflectedLabel } from "../inspector/reflected-fields";
import { assetDragFormat } from "../assets/drag";
import { assetReference } from "../assets/reference";
import { createMemo, createSignal, For, Show } from "solid-js";
import { MenuOverlay } from "../menu";
import { assets } from "../project/state";
import { TreeView, type TreeViewState, type TreeDropPlacement, type TreeItem } from "../ui/tree-view";
import { editor, hierarchy, nodeReveal, runtimeDocument, select, selection, setSceneError } from "./editor-scene";
import type { SceneTreeItem } from "./hierarchy-items";
import { componentTypes } from "./scene-document";

function treeIcon(node: Node, isRoot: boolean) {
	if (isRoot) return { glyph: "\uF5FD", kind: "scene" };
	for (let i = 0; i < node.componentCount(); i++) {
		const type = node.componentType(i);
		if (type === "Camera") return { glyph: "\uF030", kind: "camera" };
		if (type.endsWith("Light")) return { glyph: "\uF0EB", kind: "light" };
		if (type.includes("MeshDrawable")) return { glyph: "\uF1B2", kind: "mesh" };
	}
	return { glyph: "\uF111", kind: "node" };
}

function dropSlot(target: SceneTreeItem, placement: TreeDropPlacement) {
	if (placement === "inside") return { parent: target.value, index: target.value.childCount() };
	return target.parent && { parent: target.parent, index: target.index + (placement === "after" ? 1 : 0) };
}

const modelLabels: Partial<Record<string, Message>> = {
	teapot: text.teapot, cube: text.cube, sphere: text.sphere, cylinder: text.cylinder, torus: text.torus, cone: text.cone, plane: text.plane,
};
const modelRank = Object.keys(modelLabels);

function modelLibrary() {
	return assets().flatMap(entry => {
		if (entry.imported?.kind !== "mesh" && entry.imported?.kind !== "model") return [];
		const path = entry.path;
		const file = path.slice(path.lastIndexOf("/") + 1);
		const name = file.slice(0, file.lastIndexOf("."));
		const key = name.toLowerCase();
		const label = modelLabels[key];
		return [{ path, key, label: label ? t(label) : name }];
	}).sort((a, b) => {
		const ar = modelRank.indexOf(a.key), br = modelRank.indexOf(b.key);
		return (ar < 0 ? modelRank.length : ar) - (br < 0 ? modelRank.length : br) || a.label.localeCompare(b.label);
	});
}

const treeStates = new WeakMap<Node, TreeViewState>();

export function SceneTree(props: { node: Node }) {
	const state = treeStates.get(props.node) ?? {};
	treeStates.set(props.node, state);
	const items = hierarchy().items;
	const [expandRequest, setExpandRequest] = createSignal<{ key: string }>();
	const [context, setContext] = createSignal<{ item: SceneTreeItem; x: number; y: number }>();
	const [submenu, setSubmenu] = createSignal<"component" | "model">();
	const close = () => { setContext(undefined); setSubmenu(undefined); };
	const components = Object.entries(componentTypes()).map(([name, ctor]) => ({ name, ctor }));
	const scripts = () => runtimeDocument() ? [] : assets().flatMap(entry => {
		const info = entry.imported;
		return info?.kind === "script"
			? info.components.map(component => ({ ...component, reference: assetReference(entry), path: entry.path })) : [];
	});
	const canDrop = (source: TreeItem<Node>, target: TreeItem<Node>, placement: TreeDropPlacement) => {
		const slot = dropSlot(target as SceneTreeItem, placement);
		return editor.canMoveOrDelete(source as SceneTreeItem) && !!slot && source.key !== target.key &&
			!source.value.contains(slot.parent);
	};

	return (
		<>
		<TreeView state={state} items={items} label={t(text.hierarchy)} selectedKey={selection()?.id().toString()} onSelect={item => select(item.value)}
			expandRequest={expandRequest()} revealRequest={nodeReveal()}
			onContextMenu={(item, event) => {
				select(item.value);
				setContext({ item: item as SceneTreeItem, x: event.clientX, y: event.clientY });
			}}
			externalDrop={{
				format: assetDragFormat,
				accepts: (source, target, placement) => {
					const slot = dropSlot(target as SceneTreeItem, placement);
					return !!slot && editor.canDropModel(source, slot.parent);
				},
				drop: (source, target, placement) => {
					const slot = dropSlot(target as SceneTreeItem, placement);
					return !!slot && editor.dropModel(source, slot.parent, slot.index);
				},
			}}
			drag={{
				actions: ["move", "link"],
				data: item => new DragData().set(scriptReferenceFormat, { node: item.value }),
				reorder: {
					canDrop,
					drop: (source, target, placement) => {
						const slot = dropSlot(target as SceneTreeItem, placement);
						return !!slot && canDrop(source, target, placement) &&
							editor.moveNode(source as SceneTreeItem, slot.parent, slot.index);
					},
				},
			}}
			renderIcon={entry => {
				const item = entry as SceneTreeItem;
				const icon = createMemo(() => {
					item.components.track();
					return treeIcon(item.value, !item.parent);
				});
				return <span class={`editor-tree-icon editor-node-icon editor-node-icon-${icon().kind}`}
					aria-hidden="true">{icon().glyph}</span>;
			}} />
		<Show when={context()} keyed fallback={<div />}>{menu => {
			const frame = globalThis.__vibeUI.document.body.getBoundingClientRect();
			const models = createMemo(modelLibrary);
			const rows = () => submenu() === "component" ? components.length + scripts().length + 1 : submenu() === "model" ? models().length + 1 : 4;
			const height = () => Math.min(frame.height, rows() * 28 + 10);
			return (
				<MenuOverlay dismiss={close} initialFocus="editor-node-add">
					<div id="editor-node-menu" class="menu-popup editor-node-menu" role="menu"
						style={{ left: Math.max(0, Math.min(menu.x, frame.width - 208)) + "px",
							top: Math.max(0, Math.min(menu.y, frame.height - height())) + "px",
							"max-height": height() + "px" }}>
						<Show when={submenu() === "component"} fallback={
							<Show when={submenu() === "model"} fallback={<>
								<button id="editor-node-add" class="menu-item" role="menuitem" onClick={() => {
										editor.addNode(menu.item.value);
										setExpandRequest({ key: menu.item.key });
										close();
									}}>{t(text.addChildNode)}</button>
								<button id="editor-node-add-model" class="menu-item" role="menuitem"
									disabled={!models().length} onClick={() => setSubmenu("model")}>{t(text.addMesh)}</button>
								<button id="editor-node-add-component" class="menu-item" role="menuitem"
									disabled={!components.length && !scripts().length} onClick={() => setSubmenu("component")}>{t(text.addComponent)}</button>
								<button id="editor-node-delete" class="menu-item" role="menuitem"
									disabled={!editor.canMoveOrDelete(menu.item)} onClick={() => { editor.deleteNode(menu.item); close(); }}>{t(text.deleteNode)}</button>
							</>}>
								<button class="menu-item" onClick={() => setSubmenu(undefined)}>{t(text.backToAddMesh)}</button>
								<For each={models()}>{model => (
									<button class="menu-item" role="menuitem" id={"editor-add-model-" + model.path}
										onClick={() => {
											setSceneError(editor.addModel(menu.item.value, model.path, model.label) ? "" : t(text.couldNotAdd, { name: model.label }));
											setExpandRequest({ key: menu.item.key });
											close();
										}}>{model.label}</button>
								)}</For>
							</Show>
						}>
							<button class="menu-item" onClick={() => setSubmenu(undefined)}>{t(text.backToAddComponent)}</button>
							<For each={components}>{component => (
								<button class="menu-item" role="menuitem" id={"editor-add-component-" + component.name}
									onClick={() => { editor.addComponent(menu.item, component.ctor); close(); }}>{reflectedLabel(component.name)}</button>
							)}</For>
						<For each={scripts()}>{component => (
							<button class="menu-item" role="menuitem" title={component.path}
								onClick={() => { editor.addScriptComponent(menu.item, component.reference, component.id); close(); }}>
								{t(text.scriptComponentLabel, { name: component.label })}</button>
						)}</For>
						</Show>
					</div>
				</MenuOverlay>
			);
		}}</Show>
		</>
	);
}
