import { batch, createSignal } from "solid-js";

const edges = ["left", "right", "top", "bottom"] as const;
type Edge = (typeof edges)[number];
type Direction = Edge | "center";
export interface Point { x: number; y: number }
export interface Rect extends Point { width: number; height: number }
type Group = { kind: "group"; key: string; tabs: string[]; active?: string; edge?: Edge };
type Split = { kind: "split"; key: string; axis: "x" | "y"; ratio: number; first: DockNode; second: DockNode };
export type DockNode = Group | Split;
type Pane = Group & { rect: Rect };
export interface Divider { key: string; axis: Split["axis"]; rect: Rect; bounds: Rect }
type Target = { direction: Direction; group?: string; key?: string };
export interface Guide extends Target { rect: Rect; key: string }
const workspace: Group = { kind: "group", key: "workspace", tabs: [] };
const [tree, setTree] = createSignal<DockNode>(workspace);
const [open, setOpen] = createSignal<ReadonlySet<string>>(new Set());
export const [maximizedWindow, setMaximized] = createSignal<string>();
const [area, setArea] = createSignal<Rect>();
const [draggedId, setDraggedId] = createSignal<string>();
const [drag, setDrag] = createSignal<{ id: string; point: Point; suppress: boolean }>();
let serial = 0;

export function maximizeWindow(id?: string) {
	setMaximized(id && open().has(id) ? id : undefined);
}

export function mountDockLayout(layout: DockNode) {
	const previous = tree();
	setTree(layout);
	return () => setTree(previous);
}

function visit(node: DockNode, transform: (node: DockNode) => DockNode): DockNode {
	if (node.kind === "split") {
		const first = visit(node.first, transform), second = visit(node.second, transform);
		if (first !== node.first || second !== node.second) node = { ...node, first, second };
	}
	return transform(node);
}

function collapse(node: DockNode, keep: (group: Group) => Group | undefined): DockNode | undefined {
	if (node.kind === "group") return keep(node);
	const first = collapse(node.first, keep), second = collapse(node.second, keep);
	return first && second ? { ...node, first, second } : first ?? second;
}

function remove(node: DockNode, id: string): DockNode {
	return collapse(node, group => {
		if (!group.tabs.includes(id)) return group;
		const tabs = group.tabs.filter(tab => tab !== id);
		if (tabs.length || group.key === workspace.key)
			return { ...group, tabs, active: group.active === id ? tabs.at(-1) : group.active };
	}) ?? workspace;
}

function insertGroup(node: DockNode, id: string, target: Target, key: string): DockNode {
	const { direction, group } = target;
	if (direction === "center") {
		return visit(node, leaf => leaf.kind === "group" && leaf.key === group
			? { ...leaf, tabs: [...leaf.tabs, id], active: id } : leaf);
	}

	const before = direction === "left" || direction === "top";
	const split = (sibling: DockNode): Split => {
		const transferEdge = sibling.kind === "group" && sibling.edge === direction;
		const pane: Group = {
			kind: "group", key, tabs: [id], active: id, edge: !group || transferEdge ? direction : undefined,
		};
		const existing = transferEdge ? { ...sibling, edge: undefined } : sibling;
		return {
			kind: "split", key: key + "-split", axis: direction === "left" || direction === "right" ? "x" : "y",
			ratio: group ? 0.5 : before ? 0.28 : 0.72,
			first: before ? pane : existing, second: before ? existing : pane,
		};
	};
	return group ? visit(node, leaf => leaf.kind === "group" && leaf.key === group ? split(leaf) : leaf) : split(node);
}

function visibleTree(node: DockNode, dragged?: string) {
	const windows = open();
	return collapse(node, group => {
		const tabs = group.tabs.filter(id => id !== dragged && windows.has(id));
		if (tabs.length || group.key === workspace.key)
			return { ...group, tabs, active: tabs.includes(group.active ?? "") ? group.active : tabs.at(-1) };
	}) ?? workspace;
}

function layout(node: DockNode, bounds: Rect, panes: Pane[], dividers: Divider[]) {
	if (node.kind === "group") {
		panes.push({ ...node, rect: bounds });
		return;
	}
	const horizontal = node.axis === "x";
	const size = horizontal ? bounds.width : bounds.height;
	const gap = Math.min(5, Math.floor(size / 3));
	const length = Math.max(0, size - gap);
	const minimum = Math.min(72, length / 2);
	const start = Math.round(Math.max(minimum, Math.min(length - minimum, length * node.ratio)));
	const tail = size - start - gap;
	const first = horizontal ? { ...bounds, width: start } : { ...bounds, height: start };
	const second = horizontal ? { ...bounds, x: bounds.x + start + gap, width: tail }
		: { ...bounds, y: bounds.y + start + gap, height: tail };
	const rect = horizontal ? { ...bounds, x: bounds.x + start, width: gap }
		: { ...bounds, y: bounds.y + start, height: gap };
	dividers.push({ key: node.key, axis: node.axis, rect, bounds });
	layout(node.first, first, panes, dividers);
	layout(node.second, second, panes, dividers);
}

export function dockLayout(node = tree(), dragged = draggedId()) {
	const panes: Pane[] = [], dividers: Divider[] = [];
	const bounds = area();
	const id = maximizedWindow();
	if (bounds && id) panes.push({ kind: "group", key: id, tabs: [id], active: id, rect: bounds });
	else if (bounds) layout(visibleTree(node, dragged), bounds, panes, dividers);
	return { panes, dividers };
}

export function resizeDock(divider: Divider, point: Point) {
	const horizontal = divider.axis === "x";
	const bound = divider.bounds;
	const size = horizontal ? bound.width - divider.rect.width : bound.height - divider.rect.height;
	if (size <= 0) return;
	const offset = horizontal ? point.x - bound.x - divider.rect.width / 2 : point.y - bound.y - divider.rect.height / 2;
	const min = Math.min(0.35, 72 / size);
	const ratio = Math.max(min, Math.min(1 - min, offset / size));
	setTree(node => visit(node, split => split.kind === "split" && split.key === divider.key
		? { ...split, ratio } : split));
}

export function registerDockWindow(id: string, mounted: boolean) {
	if (!mounted && maximizedWindow() === id) setMaximized(undefined);
	setOpen(previous => {
		const next = new Set(previous);
		if (mounted) next.add(id);
		else next.delete(id);
		return next;
	});
}

const focusTargets = new Map<string, () => void>();

export function registerDockFocus(id: string, focus: () => void) {
	focusTargets.set(id, focus);
	return () => { if (focusTargets.get(id) === focus) focusTargets.delete(id); };
}

export function focusDockContent(id: string) {
	if (maximizedWindow() && maximizedWindow() !== id) return;
	const pane = dockLayout().panes.find(item => item.tabs.includes(id));
	if (!pane || pane.active === id) focusTargets.get(id)?.();
}

export function activateDockTab(id: string) {
	setTree(node => visit(node, group => group.kind === "group" && group.tabs.includes(id) && group.active !== id
		? { ...group, active: id } : group));
}

export function setDockArea(next?: Rect) {
	const previous = area();
	if (previous?.x !== next?.x || previous?.y !== next?.y ||
		previous?.width !== next?.width || previous?.height !== next?.height) setArea(next);
}

export function updateDockDrag(id: string, point: Point, suppress: boolean) {
	batch(() => {
		setDraggedId(id);
		setDrag({ id, point, suppress });
	});
}

function contains(rect: Rect, point: Point) {
	return point.x >= rect.x && point.x <= rect.x + rect.width &&
		point.y >= rect.y && point.y <= rect.y + rect.height;
}

function guide(target: Target, center: Point, size: number, key: string): Guide {
	return { ...target, key, rect: { x: center.x - size / 2, y: center.y - size / 2, width: size, height: size } };
}

const directions: Record<Direction, Point> = {
	left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 },
	bottom: { x: 0, y: 1 }, center: { x: 0, y: 0 },
};

export function dockGuides(panes: Pane[]): { guides: Guide[]; target?: Target } {
	const bounds = area(), cursor = drag();
	const guides: Guide[] = [];
	if (!bounds || !cursor || cursor.suppress) return { guides };
	const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
	for (const direction of edges) {
		const anchored = panes.find(pane => pane.edge === direction);
		const target: Target = anchored ? { direction: "center", group: anchored.key } : { direction };
		const delta = directions[direction];
		guides.push(guide(target, {
			x: center.x + delta.x * Math.max(0, bounds.width / 2 - 20),
			y: center.y + delta.y * Math.max(0, bounds.height / 2 - 20),
		}, 30, "edge-" + direction));
	}

	const pane = panes.find(item => contains(item.rect, cursor.point));
	if (pane) {
		const rect = pane.rect;
		const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
		const size = Math.min(30, Math.floor(Math.min(rect.width, rect.height) / 3));
		if (size >= 10) for (const direction of [...edges, "center" as const]) {
			const delta = directions[direction];
			guides.push(guide({ direction, group: pane.key }, {
				x: center.x + delta.x * size,
				y: center.y + delta.y * size,
			}, size, "pane-" + direction));
		}
	}
	const marker = guides.find(item => {
		const rect = item.rect;
		switch (item.key) {
		case "edge-left":
			return contains({ ...rect, x: bounds.x - 12, width: rect.x + rect.width - bounds.x + 12 }, cursor.point);
		case "edge-right":
			return contains({ ...rect, width: bounds.x + bounds.width - rect.x + 12 }, cursor.point);
		case "edge-top":
			return contains({ ...rect, y: bounds.y - 12, height: rect.y + rect.height - bounds.y + 12 }, cursor.point);
		case "edge-bottom":
			return contains({ ...rect, height: bounds.y + bounds.height - rect.y + 12 }, cursor.point);
		default:
			return contains(rect, cursor.point);
		}
	});
	if (marker) return { guides, target: marker };
	if (pane?.tabs.length && cursor.point.y < pane.rect.y + 38)
		return { guides, target: { direction: "center", group: pane.key } };
	return { guides };
}

export function previewRect(target?: Target) {
	const cursor = drag();
	if (!cursor || !target) return;
	const next = insertGroup(remove(tree(), cursor.id), cursor.id, target, "dock-preview-pane");
	return dockLayout(next, "").panes.find(pane => pane.tabs.includes(cursor.id))?.rect;
}

export function finishDock(commit: boolean, dockOnly = false) {
	const cursor = drag();
	batch(() => {
		if (commit && cursor) {
			const { target } = dockGuides(dockLayout().panes);
			const node = remove(tree(), cursor.id);
			if (target) setTree(insertGroup(node, cursor.id, target, "dock-" + ++serial));
			else if (!dockOnly) setTree(node);
		}
		setDraggedId(undefined);
		setDrag(undefined);
	});
}
