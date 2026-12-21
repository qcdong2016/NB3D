import { createSignal } from "solid-js";
import { t } from "../i18n";
import { text } from "../text";
import type { TreeItem } from "../ui/tree-view";

export function nodeKey(node: Node) {
	return String(node.id());
}

export function invalidation() {
	const [track, emit] = createSignal<void>(undefined, { equals: false });
	return { track, emit };
}

export type RowChange = "insert" | "remove" | "move" | "visibility";

// Keep native indices even for hidden children. Only new or newly visible slots
// need a Node lookup. Collapsed branches are lazy until the first expansion.
export class SceneTreeItem implements TreeItem<Node> {
	readonly key: string;
	readonly name = invalidation();
	readonly components = invalidation();
	private slots?: (SceneTreeItem | null | undefined)[];
	private readonly position;
	private readonly source = createSignal<(() => SceneTreeItem[]) | undefined>();

	constructor(private readonly rows: Map<number, SceneTreeItem>, readonly value: Node,
		readonly parent?: Node, index = 0) {
		this.position = createSignal(index);
		this.key = nodeKey(value);
		rows.set(value.id(), this);
		this.publish();
	}

	get index() { return this.position[0](); }

	get label() {
		this.name.track();
		return this.value.name() || (this.parent ? t(text.numberedNode, { p1: this.index + 1 }) : t(text.scene));
	}

	get children() { return this.source[0](); }

	change(kind: RowChange, index: number, destination: number) {
		const slots = this.slots;
		if (!slots) return;
		switch (kind) {
			case "insert": slots.splice(index, 0, undefined); break;
			case "remove": slots.splice(index, 1)[0]?.dispose(); break;
			case "move": slots.splice(destination, 0, slots.splice(index, 1)[0]); break;
			case "visibility":
				slots[index]?.dispose();
				slots[index] = undefined;
				break;
		}
	}

	publish() {
		const branch = this.value.childCount() > 0;
		// TreeView caches a child list for the lifetime of its loader.
		this.source[1](() => branch ? () => this.loadChildren() : undefined);
	}

	private loadChildren() {
		const slots = this.slots ??= new Array(this.value.childCount());
		const visible: SceneTreeItem[] = [];
		for (let i = 0; i < slots.length; i++) {
			if (slots[i] === undefined) {
				const child = this.value.child(i)!;
				slots[i] = child.editorVisible() ? new SceneTreeItem(this.rows, child, this.value, i) : null;
			}
			const row = slots[i];
			if (!row) continue;
			row.position[1](i);
			visible.push(row);
		}
		return visible;
	}

	private dispose() {
		this.rows.delete(this.value.id());
		if (this.slots) for (const row of this.slots) row?.dispose();
	}
}
