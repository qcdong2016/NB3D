import { isRecord } from "../assets/files";
import { isAssetReference, type AssetReference } from "../assets/reference";
import { t } from "../i18n";
import { text } from "../text";
import { expect, list, record } from "./document-values";
import type { NodeUid, SavedDocument, SavedObject } from "./scene-document";

export type ComponentUid = `cid://${string}`;
export type ObjectId = NodeUid | ComponentUid;
type Change = { target: ObjectId; field: string; key?: string; value?: unknown };

export interface PrefabInstance {
	id: NodeUid;
	source: AssetReference;
	parent?: NodeUid;
	order?: number;
	overrides?: Change[];
	removed?: ObjectId[];
}

export interface PrefabLink {
	instance: PrefabInstance;
	base: Map<ObjectId, SavedObject>;
	initial: Map<ObjectId, SavedObject>;
	nested: PrefabLink[];
	sourceRoot: NodeUid;
}

export const prefabVersion = 11;
export const sceneVersion = 12;

export function newNodeId(): NodeUid {
	return `nid://${Filesystem.randomToken().slice(0, 12)}`;
}

export function newComponentId(): ComponentUid {
	return `cid://${Filesystem.randomToken().slice(0, 12)}`;
}

export function validId(id: unknown): id is ObjectId {
	return typeof id === "string" && /^[nc]id:\/\/[0-9a-f]{12}(\/[0-9a-f]{12})*$/.test(id);
}

function indexObjects(objects: SavedObject[]) {
	return new Map(objects.map(object => [object.id, object]));
}

// Prefix each source-local identity with its instance path. The root itself
// uses the instance ID so references to it survive replacement of the source root.
function scoped(id: ObjectId, instance: NodeUid, root: NodeUid): ObjectId {
	if (id === root) return instance;
	return `${id.slice(0, 6)}${instance.slice(6)}/${id.slice(6)}` as ObjectId;
}

function mapReferences(value: unknown, map: (id: ObjectId) => ObjectId): unknown {
	if (validId(value)) return map(value);
	if (Array.isArray(value)) return value.map(item => mapReferences(item, map));
	if (!isRecord(value)) return value;
	return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, mapReferences(child, map)]));
}

function remapObject(object: SavedObject, map: (id: ObjectId) => ObjectId): SavedObject {
	if (!("node" in object)) return { ...object, id: map(object.id) as NodeUid,
		parent: object.parent && map(object.parent) as NodeUid };
	const result = { ...object, id: map(object.id) as ComponentUid, node: map(object.node) as NodeUid };
	for (const field of ["properties", "values", "state"]) {
		const group = Reflect.get(object, field);
		if (!isRecord(group)) continue;
		// Literal strings can look like IDs. References live in objects or collections.
		Reflect.set(result, field, Object.fromEntries(Object.entries(group).map(([key, value]) =>
			[key, typeof value === "string" ? value : mapReferences(value, map)])));
	}
	return result;
}

function scopeLink(link: PrefabLink, map: (id: ObjectId) => ObjectId): PrefabLink {
	const instance = mapReferences(link.instance, map) as PrefabInstance;
	return { instance, sourceRoot: link.sourceRoot, initial: new Map(),
		base: indexObjects([...link.base.values()].map(object => remapObject(object, map))),
		nested: link.nested.map(child => scopeLink(child, map)) };
}

const fields = new Set(["name", "layer", "position", "rotation", "scale", "shear"]);
const groups = new Set(["properties", "state", "values"]);

function applyChange(object: SavedObject, change: Change) {
	const data = object as unknown as Record<string, unknown>;
	const { field, key, value } = change;
	expect(Object.hasOwn(object, "node") ? groups.has(field) && typeof key === "string" :
		fields.has(field) && key === undefined, t(text.invalidComponentProperties));
	const target = key === undefined ? data : record(data[field] ??= {}, field);
	if (value === undefined) delete target[key ?? field];
	else Object.defineProperty(target, key ?? field, { value, writable: true, enumerable: true, configurable: true });
}

function equal(a: unknown, b: unknown) {
	return JSON.stringify(a) === JSON.stringify(b);
}

function changes(base: SavedObject, initial: SavedObject, current: SavedObject, previous: Change[]) {
	const result = [...previous];
	function compare(field: string, key?: string) {
		const read = (object: SavedObject) => {
			const value = Reflect.get(object, field);
			return key === undefined ? value : value?.[key];
		};
		const value = read(current);
		if (equal(read(initial), value)) return;
		const index = result.findIndex(item => item.field === field && item.key === key);
		if (index >= 0) result.splice(index, 1);
		if (!equal(read(base), value)) result.push({ target: current.id, field, key, value });
	}
	if ("node" in current) {
		for (const field of groups) {
			const keys = new Set([...Object.keys(Reflect.get(initial, field) ?? {}), ...Object.keys(Reflect.get(current, field) ?? {})]);
			for (const key of keys) compare(field, key);
		}
	} else for (const field of fields) compare(field);
	return result;
}

function childIds(objects: Iterable<SavedObject | PrefabInstance>) {
	const children = new Map<ObjectId, ObjectId[]>();
	for (const object of objects) {
		const parent = "node" in object ? object.node : object.parent;
		if (!parent) continue;
		const entries = children.get(parent) ?? [];
		entries.push(object.id);
		children.set(parent, entries);
	}
	return children;
}

export function expandDocument(data: SavedDocument, load: (source: AssetReference) => SavedDocument,
	stack: readonly AssetReference[] = []): { flat: SavedDocument; links: PrefabLink[] } {
	const links: PrefabLink[] = [];
	const objects: SavedObject[] = [];
	const inherited = new Set<ObjectId>();
	for (const item of list(data.instances ?? [])) {
		const instance = record(item, t(text.document)) as unknown as PrefabInstance;
		const { id, source } = instance;
		expect(validId(id) && id.startsWith("nid://") && isAssetReference(source) && source.startsWith("uid://"),
			t(text.invalidNodeHierarchy));
		expect(!stack.includes(source) && stack.length < 64, t(text.prefabCycle) + " " + [...stack, source].join(" → "));
		const child = load(source);
		expect(child?.version === prefabVersion, t(text.unsupportedDocumentVersion));
		const { flat, links: nested } = expandDocument(child, load, [...stack, source]);
		const map = (target: ObjectId) => scoped(target, id, flat.root);
		const base = indexObjects(flat.objects.map(object => remapObject(object, map)));
		expect(base.size === flat.objects.length, t(text.duplicateNodeId));
		const effective = indexObjects(structuredClone([...base.values()]));
		const root = effective.get(id);
		expect(root && !("node" in root), t(text.invalidNodeHierarchy));
		root.parent = instance.parent;
		root.order = instance.order;
		for (const change of instance.overrides ?? []) {
			expect(validId(change.target), t(text.invalidNodeHierarchy));
			const object = effective.get(change.target);
			if (object) applyChange(object, change);
		}
		const removed = new Set(instance.removed);
		expect([...removed].every(validId) && !removed.has(id), t(text.invalidNodeHierarchy));
		// New descendants of an explicitly removed node must also stay hidden.
		if (removed.size) {
			const children = childIds(effective.values());
			for (const target of removed)
				for (const child of children.get(target) ?? []) removed.add(child);
		}
		for (const object of effective.values()) if (!removed.has(object.id)) {
			objects.push(object);
			if (object.id !== id) inherited.add(object.id);
		}
		links.push({ instance, base, initial: new Map(), sourceRoot: flat.root, nested: nested.map(link => scopeLink(link, map)) });
	}
	for (const object of list(data.objects)) {
		const entry = record(object, t(text.document));
		expect(validId(entry.id), t(text.invalidNodeHierarchy));
		objects.push({ ...entry } as unknown as SavedObject);
	}
	// Only local children occupy explicit insertion slots. Keep the relative
	// order of inherited siblings even when the source adds or removes children.
	const ids = new Set<ObjectId>();
	const siblings = new Map<NodeUid, Extract<SavedObject, { type: "Node" }>[]>();
	for (const object of objects) {
		expect(!ids.has(object.id), t(text.duplicateNodeId) + " " + object.id);
		ids.add(object.id);
		if ("node" in object || !object.parent) continue;
		const entries = siblings.get(object.parent) ?? [];
		entries.push(object);
		siblings.set(object.parent, entries);
	}
	for (const entries of siblings.values()) {
		if (!entries.some(item => inherited.has(item.id))) continue;
		entries.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
		const ordered = entries.filter(item => inherited.has(item.id));
		for (const item of entries) if (!inherited.has(item.id)) ordered.splice(item.order ?? 0, 0, item);
		ordered.forEach((item, order) => { item.order = order; });
	}
	return { flat: { ...data, objects, instances: undefined }, links };
}

export function captureInstances(links: PrefabLink[], flat: SavedDocument) {
	const live = indexObjects(flat.objects);
	for (const link of links) {
		link.initial.clear();
		for (const id of link.base.keys()) {
			const object = live.get(id);
			if (object) link.initial.set(id, structuredClone(object));
		}
	}
}

export function packDocument(flat: SavedDocument, links: PrefabLink[]): SavedDocument {
	if (!links.length) return flat;
	const live = indexObjects(flat.objects);
	const instances: PrefabInstance[] = [];
	const flatIds = new Set(live.keys());
	for (const { instance, base, initial } of links) {
		const root = live.get(instance.id);
		if (!root || "node" in root) continue;
		const removed = new Set(instance.removed);
		const previous = new Map<ObjectId, Change[]>();
		for (const change of instance.overrides ?? []) {
			const entries = previous.get(change.target) ?? [];
			entries.push(change);
			previous.set(change.target, entries);
		}
		const overrides: Change[] = [];
		for (const [id, source] of base) {
			const current = live.get(id);
			const before = initial.get(id);
			if (!current) {
				const owner = "node" in source ? source.node : source.parent;
				if (before && owner && initial.has(owner) && !flatIds.has(owner)) continue;
				if (before) removed.add(id);
				continue;
			}
			if (!("node" in current) && id !== instance.id)
				expect(current.parent === (source as typeof current).parent, t(text.invalidNodeHierarchy));
			overrides.push(...changes(source, before ?? source, current, previous.get(id) ?? []));
			previous.delete(id);
			live.delete(id);
		}
		for (const entries of previous.values()) overrides.push(...entries);
		instances.push({ id: instance.id, source: instance.source, parent: root.parent, order: root.order,
			overrides: overrides.length ? overrides : undefined, removed: removed.size ? [...removed] : undefined });
	}
	return { ...flat, objects: [...live.values()], instances: instances.length ? instances : undefined };
}

export type PrefabAction =
	| { kind: "unpack" | "unpackAll"; link: PrefabLink }
	| { kind: "remove"; component: ComponentUid }
	| { kind: "apply" | "revert"; link: PrefabLink; change?: Change; removed?: ObjectId };

// Placement belongs to the host, including when other changes are applied or reverted in bulk.
function placement(root: NodeUid, change: Change) {
	return change.target === root && (change.field === "position" || change.field === "rotation");
}

function matches(change: Change, selected: Change) {
	return change.target === selected.target && change.field === selected.field && change.key === selected.key;
}

// Carry authored overrides down one layer without diffing raw JSON against
// engine-normalized floats, default properties or resolved resource values.
export function unpackDocument(flat: SavedDocument, links: PrefabLink[], link: PrefabLink, recursive: boolean) {
	const packed = packDocument(flat, links);
	const outer = packed.instances?.find(item => item.id === link.instance.id);
	expect(outer, t(text.invalidNodeHierarchy));
	const added = recursive ? additions(packed, link, links) : new Set<ObjectId>();
	const remaining = links.filter(item => item !== link && !added.has(item.instance.id));
	if (!recursive) {
		const children = link.nested.map(child => {
			const instance = { ...child.instance };
			const inherited = outer.overrides?.filter(item => child.base.has(item.target)) ?? [];
			instance.overrides = [...(instance.overrides ?? []).filter(item => !inherited.some(change => matches(item, change))), ...inherited];
			instance.removed = [...(instance.removed ?? []), ...outer.removed?.filter(id => child.base.has(id)) ?? []];
			return { ...child, instance, initial: new Map<ObjectId, SavedObject>() };
		});
		captureInstances(children, flat);
		remaining.push(...children);
	}
	return packDocument(flat, remaining);
}

// Local additions are ordinary host objects. An added instance contributes
// all its inherited IDs to the subtree, but retains its own link on Apply.
function additions(doc: SavedDocument, link: PrefabLink, links: PrefabLink[]) {
	const owned = new Set(link.base.keys());
	const added = new Set<ObjectId>();
	const children = childIds([...doc.objects, ...(doc.instances ?? [])]);
	const roots = new Map(links.map(item => [item.instance.id, item]));
	for (const parent of owned) {
		for (const id of children.get(parent) ?? []) {
			if (owned.has(id)) continue;
			const nested = roots.get(id as NodeUid);
			for (const target of nested?.base.keys() ?? [id]) {
				owned.add(target);
				added.add(target);
			}
		}
	}
	return added;
}

export function prefabDetails(doc: SavedDocument, link: PrefabLink, links: PrefabLink[]) {
	const added = additions(doc, link, links);
	const instance = doc.instances?.find(item => item.id === link.instance.id);
	if (!instance) return;
	const labels = doc.objects.filter(item => added.has(item.id)).map(item =>
		"node" in item ? item.type : item.name ?? item.id);
	for (const item of doc.instances ?? []) if (added.has(item.id)) labels.push(item.source);
	const bulk = Boolean(labels.length || instance.removed?.length ||
		instance.overrides?.some(change => !placement(instance.id, change)));
	return { ...instance, labels, bulk };
}

function removeInherited(source: SavedDocument, removed: ObjectId[], links: PrefabLink[]) {
	const deleted = new Set(removed);
	const children = childIds([...source.objects, ...(source.instances ?? [])]);
	for (const id of deleted) {
		for (const child of children.get(id) ?? []) deleted.add(child);
		const nested = links.find(link => link.instance.id === id);
		if (nested) for (const target of nested.base.keys()) deleted.add(target);
	}
	source.objects = source.objects.filter(item => !deleted.has(item.id));
	source.instances = source.instances?.filter(item => !deleted.has(item.id));
	for (const instance of source.instances ?? []) {
		const child = links.find(link => link.instance.id === instance.id);
		for (const id of removed) if (child?.base.has(id)) (instance.removed ??= []).push(id);
	}
}

// Work in the source's ID space only for explicit Apply. A source prefab
// cannot hold a reference back into its host document.
export function editOverrides(doc: SavedDocument, action: Extract<PrefabAction, { kind: "apply" | "revert" }>,
	links: PrefabLink[], source?: SavedDocument) {
	const { link, change, removed } = action;
	const instance = doc.instances?.find(item => item.id === link.instance.id);
	expect(instance, t(text.invalidNodeHierarchy));
	const all = !change && !removed;
	const chosen = (item: Change) => change ? matches(item, change) : all && !placement(instance.id, item);
	const selected = instance.overrides?.filter(chosen) ?? [];
	instance.overrides = instance.overrides?.filter(item => !chosen(item));
	const removals = instance.removed ?? [];
	if (all) instance.removed = undefined;
	else if (removed) instance.removed = removals.filter(id => id !== removed);

	const added = all ? additions(doc, link, links) : new Set<ObjectId>();
	const objectsToMove = doc.objects.filter(item => added.has(item.id));
	const linksToMove = doc.instances?.filter(item => added.has(item.id)) ?? [];
	doc.objects = doc.objects.filter(item => !added.has(item.id));
	doc.instances = doc.instances?.filter(item => !added.has(item.id));
	if (!source) return;
	const local = (id: ObjectId) => {
		if (added.has(id)) return id;
		expect(link.base.has(id), t(text.externalPrefabReference));
		if (id === instance.id) return link.sourceRoot;
		return (id.slice(0, 6) + id.slice(instance.id.length + 1)) as ObjectId;
	};
	if (all && removals.length) {
		const nested = link.nested.map(child => scopeLink(child, id =>
			link.base.has(id) ? local(id) : id));
		removeInherited(source, removals.map(local), nested);
	}
	for (const item of objectsToMove) source.objects.push(remapObject(item, local));
	for (const item of linksToMove) (source.instances ??= []).push(mapReferences(item, local) as PrefabInstance);
	if (added.size) {
		const remap = (id: ObjectId) => added.has(id) ? scoped(id, instance.id, link.sourceRoot) : id;
		doc.objects = doc.objects.map(item => remapObject(item, remap));
		doc.instances = mapReferences(doc.instances, remap) as PrefabInstance[];
	}
	const objects = indexObjects(source.objects);
	for (const item of selected) {
		if (all && removals.includes(item.target)) continue;
		const target = local(item.target);
		const value = typeof item.value === "string" ? item.value : mapReferences(item.value, local);
		const update = { ...item, target, value };
		const object = objects.get(target);
		if (object) applyChange(object, update);
		else {
			const child = link.nested.find(child => child.base.has(item.target));
			const nested = child && source.instances?.find(entry => entry.id === local(child.instance.id));
			expect(nested, t(text.invalidNodeHierarchy));
			nested.overrides = [...(nested.overrides ?? []).filter(entry => !matches(entry, update)), update];
		}
	}
}
