import { t, type Message } from "../i18n";
import { text } from "../text";
import { DragData } from "../ui/drag";
import { scriptReferenceFormat } from "../scripts/reference-drag";
import { assetDragFormat } from "../assets/drag";
import { assetReference } from "../assets/reference";
import { createMemo, createSignal, Show } from "solid-js";
import { MenuList, MenuOverlay, type MenuEntry } from "../menu";
import { projects } from "../project/store";
import { assets } from "../project/state";
import { TreeView, type TreeViewState, type TreeDropPlacement, type TreeItem } from "../ui/tree-view";
import { document, editor, hierarchy, nodeReveal, runtimeDocument, select, selectedNodes, selectNodes, reportSceneError } from "./editor-scene";
import { nodeKey, type SceneTreeItem } from "./hierarchy-items";
import { componentTypes, documentKind } from "./scene-document";

function treeIcon(node: Node, isRoot: boolean) {
	const link = editor.instance(node);
	if (link) return document().resources.dependencies.get(link.instance.source) === ""
		? { glyph: "\uF071", kind: "missing" } : { glyph: "\uF1B2", kind: "prefab" };
	if (isRoot) return { glyph: "\uF5FD", kind: "scene" };
	for (let i = 0; i < node.componentCount(); i++) {
		const type = node.componentType(i);
		if (type === "Camera") return { glyph: "\uF030", kind: "camera" };
		if (type.endsWith("Light")) return { glyph: "\uF0EB", kind: "light" };
		if (type.endsWith("MeshRenderer") || type === "LODGroup") return { glyph: "\uF1B2", kind: "mesh" };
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
	const selectedKeys = createMemo(() => new Set(selectedNodes().map(nodeKey)));
	const [expandRequest, setExpandRequest] = createSignal<{ key: string }>();
	const [context, setContext] = createSignal<{ item: SceneTreeItem; x: number; y: number }>();
	const close = () => setContext(undefined);
	const components = Object.entries(componentTypes()).map(([name, ctor]) => ({
		name, ctor, group: NB3DRegistry.find(name)?.classMeta("Group") ?? "",
	}));
	const componentGroups = [...new Set(components.map(component => component.group).filter(Boolean))].sort();
	const scripts = () => runtimeDocument() ? [] : assets().flatMap(entry => {
		const info = entry.imported;
		return info?.kind === "script" && info.component
			? [{ ...info.component, reference: assetReference(entry), path: entry.path }] : [];
	});
	const canDrop = (source: TreeItem<Node>, target: TreeItem<Node>, placement: TreeDropPlacement) => {
		const slot = dropSlot(target as SceneTreeItem, placement);
		return editor.canMove(source as SceneTreeItem) && !!slot && source.key !== target.key &&
			!source.value.contains(slot.parent);
	};

	return (
		<>
		<TreeView state={state} items={items} label={t(text.hierarchy)} selectedKeys={selectedKeys()}
			onSelect={(item, event) => selectNodes([item.value], event.shiftKey || event.ctrlKey || event.metaKey ? "toggle" : "replace")}
			onDoubleClick={item => editor.focusNode(item.value)}
			expandRequest={expandRequest()} revealRequest={nodeReveal()}
			onContextMenu={(item, event) => {
				select(item.value);
				setContext({ item: item as SceneTreeItem, x: event.clientX, y: event.clientY });
			}}
			externalDrop={{
				format: assetDragFormat,
				accepts: (source, target, placement) => {
					const slot = dropSlot(target as SceneTreeItem, placement);
					return !!slot && editor.canDropAsset(source, slot.parent);
				},
				drop: (source, target, placement) => {
					const slot = dropSlot(target as SceneTreeItem, placement);
					return !!slot && editor.dropAsset(source, slot.parent, slot.index);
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
			const frame = globalThis.__nb3dUI.document.getElementById("editor-overlays")?.getBoundingClientRect() ??
				globalThis.__nb3dUI.document.body.getBoundingClientRect();
			const models = createMemo(modelLibrary);
			const scriptComponents = scripts();
			const componentItems: MenuEntry[] = [
				...componentGroups.map(group => ({
					label: group,
					icon: group === "Lighting" ? "\uF0EB" : "\uF1B2",
					children: components.filter(component => component.group === group).map(component => ({
						id: "editor-add-component-" + component.name,
						label: component.name,
						icon: group === "Lighting" ? "\uF0EB" : "\uF1B2",
						run: () => editor.addComponent(menu.item, component.ctor),
					})),
				})),
				...components.filter(component => !component.group).map(component => ({
					id: "editor-add-component-" + component.name,
					label: component.name,
					icon: "\uF12E",
					run: () => editor.addComponent(menu.item, component.ctor),
				})),
				...(scriptComponents.length ? [{
					label: "Scripts",
					icon: "\uF121",
					children: scriptComponents.map(script => ({
						id: "editor-add-script-component-" + script.reference,
						label: script.label,
						icon: "\uF121",
						run: () => editor.addScriptComponent(menu.item, script.reference),
					})),
				}] : []),
			];
			const link = editor.instance(menu.item.value);
			const source = link && projects.assetPath(link.instance.source);
			const items: MenuEntry[] = [
				...(link && !runtimeDocument() ? [
					{ id: "editor-open-prefab", label: t(text.openPrefab), disabled: !source || documentKind(source) !== "prefab",
						run: () => source && editor.openDocument(source) },
					{ id: "editor-unpack", label: t(text.unpackPrefab), disabled: !source || !document().resources.links.includes(link),
						run: () => editor.rebuildPrefabs({ kind: "unpack", link }) },
					{ id: "editor-unpack-all", label: t(text.unpackAll), disabled: !source || !document().resources.links.includes(link),
						run: () => editor.rebuildPrefabs({ kind: "unpackAll", link }) },
				] : []),
				{ id: "editor-node-add", label: t(text.addChildNode), icon: "\uF067", run: () => {
					editor.addNode(menu.item.value);
					setExpandRequest({ key: menu.item.key });
				} },
				{ id: "editor-node-add-model", label: t(text.addMesh), icon: "\uF1B2", disabled: !models().length,
					separatorBefore: true,
					children: models().map(model => ({
						id: "editor-add-model-" + model.path,
						label: model.label,
						icon: "\uF1B2",
						run: () => {
							if (!editor.addModel(menu.item.value, model.path, model.label))
								reportSceneError(t(text.couldNotAdd, { name: model.label }), model.path);
							setExpandRequest({ key: menu.item.key });
						},
					})) },
				{ id: "editor-node-add-component", label: t(text.addComponent), icon: "\uF12E", disabled: !componentItems.length,
					children: componentItems },
				{ id: "editor-node-delete", label: t(text.deleteNode), icon: "\uF1F8", disabled: !editor.canDelete(menu.item),
					separatorBefore: true,
					run: () => editor.deleteNode(menu.item) },
			];
			const left = Math.max(0, Math.min(menu.x - frame.left, frame.width - 256));
			const top = Math.max(0, Math.min(menu.y - frame.top, frame.height - 36));
			return (
				<MenuOverlay dismiss={close} initialFocus="editor-node-add">
					<MenuList id="editor-node-menu" ariaLabel={t(text.hierarchy)} class="editor-node-menu"
						items={items} left={left} top={top} maxHeight={Math.max(0, frame.height - 8)} select={close} />
				</MenuOverlay>
			);
		}}</Show>
		</>
	);
}
