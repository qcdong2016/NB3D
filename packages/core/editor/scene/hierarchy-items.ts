import { t } from "../i18n";
import { text } from "../text";
import { createSignal } from "solid-js";
import type { TreeItem } from "../ui/tree-view";

export type SceneTreeItem = TreeItem<Node> & { parent?: Node; index: number };

const [nameRevision, bumpNames] = createSignal(0);

export { bumpNames };

export function nodeKey(node: Node) {
	return String(node.id());
}

export function sceneItem(node: Node, parent?: Node, index = 0): SceneTreeItem {
	return {
		key: nodeKey(node),
		value: node,
		parent,
		index,
		get label() {
			nameRevision();
			return node.name() || (parent ? t(text.numberedNode, { p1: index + 1 }) : t(text.scene));
		},
		children: node.childCount() ? () => {
			const children: TreeItem<Node>[] = [];
			for (let i = 0; i < node.childCount(); i++) {
				const child = node.child(i);
				if (child && child.editorVisible?.() !== false) children.push(sceneItem(child, node, i));
			}
			return children;
		} : undefined,
	};
}
