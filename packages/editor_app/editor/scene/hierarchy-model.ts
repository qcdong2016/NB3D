import { batch } from "solid-js";
import { invalidation, SceneTreeItem, type RowChange } from "./hierarchy-items";

export type ObserveScene = typeof import("*.node").default.observeScene;
type Listener = NonNullable<Parameters<ObserveScene>[1]>;
type Change = Exclude<Parameters<Listener>[1], RowChange> | "children";

// Only fields currently read by the inspector need a dependency.
export class InspectedNode {
	readonly name = invalidation();
	readonly transform = invalidation();
	readonly layer = invalidation();
	readonly components = invalidation();
	readonly scripts = invalidation();
	readonly resources = invalidation();
	private readonly fields = new Map<number, Map<string, ReturnType<typeof invalidation>>>();

	constructor(readonly node: Node) {}

	trackProperty(index: number, field: string) {
		let fields = this.fields.get(index);
		if (!fields) this.fields.set(index, fields = new Map());
		let event = fields.get(field);
		if (!event) fields.set(field, event = invalidation());
		event.track();
	}

	propertyChanged(index: number, field: string) {
		const fields = this.fields.get(index);
		if (field) fields?.get(field)?.emit();
		else if (fields) for (const event of fields.values()) event.emit();
	}
}

export class HierarchyModel {
	readonly items: SceneTreeItem[];
	readonly structure = invalidation();
	readonly references = invalidation();
	private readonly rows = new Map<number, SceneTreeItem>();
	private readonly pending = new Map<number, Set<Change>>();
	private readonly properties = new Map<number, Set<string>>();
	private inspected?: InspectedNode;
	private subscribe?: ObserveScene;

	constructor(readonly root: Node, private readonly prune: (visible: (node: Node) => boolean) => void) {
		this.items = [new SceneTreeItem(this.rows, root)];
	}

	observe(subscribe: ObserveScene, inspected?: InspectedNode) {
		this.properties.clear();
		this.subscribe = subscribe;
		this.inspected = inspected;
		subscribe(this.root, this.receive, inspected?.node.id() ?? 0);
	}

	disconnect() {
		this.subscribe?.();
		this.subscribe = undefined;
		this.pending.clear();
		this.properties.clear();
		this.inspected = undefined;
	}

	// Coalesce a script callback's writes before updating Solid. Reparenting can
	// detach and reattach a node in the same turn, so check selection afterwards.
	private readonly receive: Listener = (id, kind, index, field, destination) => {
		if (!this.pending.size) queueMicrotask(() => batch(() => this.flush()));
		let kinds = this.pending.get(id);
		if (!kinds) this.pending.set(id, kinds = new Set());
		if (kind === "insert" || kind === "remove" || kind === "move" || kind === "visibility") {
			this.rows.get(id)?.change(kind, index, destination);
			kinds.add("children");
			return;
		}
		kinds.add(kind);
		if (kind === "property") {
			let fields = this.properties.get(index);
			if (!fields) this.properties.set(index, fields = new Set());
			fields.add(field);
		}
	};

	private flush() {
		const inspected = this.inspected;
		const selected = inspected?.node.id();
		let structure = false, names = false;
		for (const [id, kinds] of this.pending) {
			const row = this.rows.get(id);
			const target = id === selected ? inspected : undefined;
			if (kinds.has("children")) {
				structure = true;
				row?.publish();
			}
			if (kinds.has("components")) {
				structure = true;
				row?.components.emit();
				target?.components.emit();
			}
			if (kinds.has("name")) {
				names = true;
				row?.name.emit();
				target?.name.emit();
			}
			if (kinds.has("layer")) target?.layer.emit();
			if (kinds.has("transform")) target?.transform.emit();
			if (target && kinds.has("property"))
				for (const [index, fields] of this.properties)
					for (const field of fields) target.propertyChanged(index, field);
		}
		this.pending.clear();
		this.properties.clear();
		if (structure) {
			this.structure.emit();
			if (inspected) this.prune(node => this.visible(node));
		}
		if (structure || names) this.references.emit();
	}

	private visible(node: Node) {
		const rootId = this.root.id();
		for (let n: Node | undefined = node; n?.editorVisible(); n = n.parent())
			if (n.id() === rootId) return true;
		return false;
	}
}
