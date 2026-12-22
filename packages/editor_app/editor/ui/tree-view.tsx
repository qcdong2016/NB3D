import { t } from "../i18n";
import { text } from "../text";
import { clearTimeout, setTimeout } from "node:timers";
import { createEffect, createMemo, createSelector, createSignal, For, on, onCleanup, onMount, Show, type JSX } from "solid-js";
import type { Element, PointerEvent } from "../runtime/nb3d-ui";
import { cancelPointerDrag, dragFormat, pointerDragActive, registerDropTarget, startDrag, type DragAction, type DragData, type DragFormat } from "./drag";

export interface TreeItem<T> {
	key: string;
	label: string;
	value: T;
	children?: () => TreeItem<T>[];
}

export interface TreeRevealRequest {
	key: string;
	ancestors: readonly string[];
}

export interface TreeViewState {
	expanded?: Set<string>;
	scrollTop?: number;
}

interface TreeViewProps<T, External> {
	state?: TreeViewState;
	items: readonly TreeItem<T>[];
	label: string;
	selectedKey?: string;
	selectedKeys?: ReadonlySet<string>;
	onSelect: (item: TreeItem<T>, event: PointerEvent) => void;
	onDoubleClick?: (item: TreeItem<T>) => void;
	renderIcon: (item: TreeItem<T>, expanded: boolean) => JSX.Element;
	highlightRow?: (item: TreeItem<T>, expanded: boolean) => boolean;
	emptyBranch?: string;
	expandInitially?: readonly string[];
	expandRequest?: { key: string; ancestors?: readonly string[] };
	revealRequest?: TreeRevealRequest;
	onContextMenu?: (item: TreeItem<T>, event: PointerEvent) => void;
	onBackgroundContextMenu?: (event: PointerEvent) => void;
	externalDrop?: {
		format: DragFormat<External>;
		accepts: (source: External, target: TreeItem<T>, placement: TreeDropPlacement) => boolean;
		drop: (source: External, target: TreeItem<T>, placement: TreeDropPlacement) => boolean;
	};
	drag?: {
		data: (item: TreeItem<T>) => DragData | undefined;
		actions: readonly DragAction[];
		reorder?: {
			insideOnly?: boolean;
			canDrop: (source: TreeItem<T>, target: TreeItem<T>, placement: TreeDropPlacement) => boolean;
			drop: (source: TreeItem<T>, target: TreeItem<T>, placement: TreeDropPlacement) => boolean;
		};
	};
}

export type TreeDropPlacement = "before" | "inside" | "after";

type TreeRow<T> = { item: TreeItem<T>; depth: number; empty?: true };

const rowHeight = 19;
const overscan = 6;
const locateFlashMs = 300;
const indent = (depth: number) => 4 + depth * 14;

function TreeIndent(props: { depth: number }) {
	return <div class="editor-tree-indent" style={{ width: indent(props.depth) + "px" }} />;
}

export function TreeView<T, External = never>(props: TreeViewProps<T, External>) {
	const [expanded, setExpanded] = createSignal(props.state?.expanded ?? new Set([...props.items.map(item => item.key), ...(props.expandInitially ?? [])]));
	const isExpanded = createSelector(expanded, (key: string, keys) => keys.has(key));
	const isSelected = createSelector(() => props.selectedKey);
	const isLocated = createSelector(() => props.revealRequest?.key);
	const [flashingReveal, setFlashingReveal] = createSignal<TreeRevealRequest>();
	const [scrollTop, setScrollTop] = createSignal(props.state?.scrollTop ?? 0);
	const [viewportRows, setViewportRows] = createSignal(48);
	const [dropTarget, setDropTarget] = createSignal<{ key: string; placement: TreeDropPlacement }>();
	const rowFormat = dragFormat<{ tree: Element; item: TreeItem<T> }>("application/x-nb3d-tree-row");
	const childCache = new WeakMap<NonNullable<TreeItem<T>["children"]>, TreeItem<T>[]>();
	const rowCache = new WeakMap<TreeItem<T>, TreeRow<T>>();
	let viewport!: Element;

	function expand(key: string) {
		setExpanded(previous => previous.has(key) ? previous : new Set([...previous, key]));
	}

	createEffect(() => {
		const request = props.expandRequest;
		if (!request) return;
		if (request.ancestors) {
			request.ancestors.forEach(expand);
			return;
		}
		const parts = request.key.split("/");
		for (let i = 1; i <= parts.length; i++)
			expand(parts.slice(0, i).join("/"));
	});

	// A dock can resize independently of the window. The full UI height is an upper
	// bound on any dock viewport, so dock resizing never reveals unmounted rows.
	onMount(() => {
		const state = props.state;
		if (state) {
			if (state.scrollTop) viewport.scrollTo({ top: state.scrollTop });
			onCleanup(() => {
				state.expanded = expanded();
				state.scrollTop = scrollTop();
			});
		}
		const body = globalThis.__nb3dUI.document.body;
		const measure = () => setViewportRows(Math.max(1, Math.ceil(body.getBoundingClientRect().height / rowHeight)));
		measure();
		body.addEventListener("resize", measure);
		onCleanup(() => body.removeEventListener("resize", measure));
		const unregister = registerDropTarget(viewport, rowFormat, {
			resolve: ({ tree, item }, context) =>
				tree === viewport ? reorderTarget(item, context.pointer, !context.final) : undefined,
			feedback: state => { if (state !== "accepted") setDropTarget(undefined); },
		});
		const external = props.externalDrop;
		const unregisterExternal = external && registerDropTarget(viewport, external.format, {
			resolve: (source, context) => {
				const row = rowAtDrop(context.pointer, !context.final);
				const hit = row && row.item === props.items[0] ? { ...row, placement: "inside" as const } : row ??
					(insideTree(context.pointer) && props.items[0] ? { item: props.items[0], placement: "inside" as const } : undefined);
				if (!hit || !external.accepts(source, hit.item, hit.placement)) return;
				setDropTarget({ key: hit.item.key, placement: hit.placement });
				return { action: "link", run: () => {
					if (external.drop(source, hit.item, hit.placement) && hit.placement === "inside") expand(hit.item.key);
				} };
			},
			feedback: state => { if (state !== "accepted") setDropTarget(undefined); },
		});
		onCleanup(() => {
			cancelPointerDrag(viewport);
			unregister();
			unregisterExternal?.();
		});
	});

	const rows = createMemo(() => {
		const result: TreeRow<T>[] = [];
		const openKeys = expanded();
		const visit = (item: TreeItem<T>, depth: number) => {
			let row = rowCache.get(item);
			if (!row || row.depth !== depth) {
				row = { item, depth };
				rowCache.set(item, row);
			}
			result.push(row);
			if (!openKeys.has(item.key)) return;
			const load = item.children;
			if (!load) return;
			let children = childCache.get(load);
			if (!children) {
				children = load();
				childCache.set(load, children);
			}
			if (children.length === 0 && props.emptyBranch) result.push({ item, depth: depth + 1, empty: true });
			for (const child of children) visit(child, depth + 1);
		};
		for (const item of props.items) visit(item, 0);
		return result;
	});

	const first = createMemo(() => Math.min(
		Math.max(0, Math.floor(scrollTop() / rowHeight) - overscan),
		Math.max(0, rows().length - viewportRows()),
	));
	const last = createMemo(() => Math.min(rows().length, first() + viewportRows() + 2 * overscan));
	const mountedRows = createMemo(() => rows().slice(first(), last()));

	createEffect(on(() => props.revealRequest, request => {
		setFlashingReveal(undefined);
		if (!request) return;
		setExpanded(previous => new Set([...previous, ...request.ancestors]));
		let canceled = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		onCleanup(() => {
			canceled = true;
			if (timer !== undefined) clearTimeout(timer);
		});
		// Wait for the expanded rows and virtual spacers to update the scroll range.
		queueMicrotask(() => {
			if (canceled) return;
			const index = rows().findIndex(row => !row.empty && row.item.key === request.key);
			if (index < 0) return;
			const top = index * rowHeight;
			const scroll = viewport.scrollTop;
			const height = viewport.clientHeight;
			if (top < scroll || top + rowHeight > scroll + height) {
				viewport.scrollTo({ top: top < scroll ? top : top + rowHeight - height });
				setScrollTop(viewport.scrollTop);
			}
			setFlashingReveal(request);
			timer = setTimeout(() => setFlashingReveal(undefined), locateFlashMs);
		});
	}));

	function toggle(item: TreeItem<T>) {
		setExpanded(previous => {
			const next = new Set(previous);
			if (!next.delete(item.key)) next.add(item.key);
			else if (item.children) childCache.delete(item.children);
			return next;
		});
	}

	function insideTree(event: PointerEvent) {
		const rect = viewport.getBoundingClientRect();
		return event.clientX >= rect.left && event.clientX < rect.right &&
			event.clientY >= rect.top && event.clientY < rect.bottom;
	}

	function rowAtDrop(event: PointerEvent, scroll: boolean, insideOnly = false) {
		if (!insideTree(event)) return;
		const rect = viewport.getBoundingClientRect();
		const y = event.clientY;
		if (scroll && (y < rect.top + rowHeight || y > rect.bottom - rowHeight)) {
			const step = y < rect.top + rowHeight ? -rowHeight : rowHeight;
			viewport.scrollTo({ top: viewport.scrollTop + step });
			setScrollTop(viewport.scrollTop);
		}
		const position = y - rect.top + viewport.scrollTop;
		const row = rows()[Math.floor(position / rowHeight)];
		if (!row || row.empty) return;
		const fraction = position % rowHeight / rowHeight;
		const placement: TreeDropPlacement = insideOnly ? "inside" :
			fraction < 0.25 ? "before" : fraction > 0.75 ? "after" : "inside";
		return { item: row.item, placement };
	}

	function reorderTarget(source: TreeItem<T>, event: PointerEvent, scroll: boolean) {
		const reorder = props.drag?.reorder;
		if (!reorder) return;
		const hit = rowAtDrop(event, scroll, reorder.insideOnly);
		if (!hit || !reorder.canDrop(source, hit.item, hit.placement)) return;
		const { item, placement } = hit;
		setDropTarget({ key: item.key, placement });
		return { action: "move" as const, run: () => {
			if (reorder.drop(source, item, placement) && placement === "inside") expand(item.key);
		} };
	}

	function Row(row: TreeRow<T>) {
		const item = row.item;
		const isBranch = () => Boolean(item.children);
		const open = () => isBranch() && isExpanded(item.key);
		const selected = () => props.selectedKeys?.has(item.key) ?? isSelected(item.key);
		const located = () => isLocated(item.key);
		const arrow = () => open() ? "\uF0D7" : "\uF0DA";
		const expandedState = () => open() ? "true" : "false";
		const placement = () => dropTarget()?.key === item.key ? dropTarget()?.placement : undefined;
		const highlighted = () => props.highlightRow?.(item, open());
		const rowClass = () => [
			"editor-tree-row",
			selected() ? "editor-tree-selected" : located() ? "editor-tree-located" : "",
			highlighted() ? "editor-tree-refreshed" : "",
			located() && flashingReveal() === props.revealRequest ? "editor-tree-locate-flash" : "",
			placement() === "inside" ? "editor-tree-drop-inside" : "",
		].filter(Boolean).join(" ");
		return (
			<div class="editor-tree-item" style={{ height: rowHeight + "px" }} onPointerDown={(event: PointerEvent) => {
				if (event.button !== 2 || !props.onContextMenu || pointerDragActive()) return;
				event.preventDefault();
				event.stopPropagation();
				props.onContextMenu(item, event);
			}}>
				<button class={rowClass()}
					data-tree-key={item.key} title={item.label}
					aria-pressed={selected() ? "true" : "false"}
					onPointerDown={(event: PointerEvent) => {
						if (event.button !== 0 || pointerDragActive()) return;
						const config = props.drag;
						const data = config?.data(item);
						if (!config || !data) return;
						startDrag(event, event.target, viewport, {
							data: data.set(rowFormat, { tree: viewport, item }), actions: config.actions, label: item.label,
							icon: () => props.renderIcon(item, false),
						});
					}}
					onClick={(event: PointerEvent) => props.onSelect(item, event)}
					onDblClick={() => props.onDoubleClick?.(item)}>
					<TreeIndent depth={row.depth} />
					<span class="editor-tree-arrow" aria-hidden="true" style={{ width: rowHeight + "px" }} />
					{props.renderIcon(item, open())}
					<span class="editor-tree-name">{item.label}</span>
				</button>
				<Show when={isBranch()} fallback={<div />}>
					<button class="editor-tree-toggle" style={{ left: (indent(row.depth) + 5) + "px", width: rowHeight + "px" }}
						aria-label={open() ? t(text.collapse) : t(text.expand)} aria-expanded={expandedState()}
						onClick={() => toggle(item)}>{arrow()}</button>
				</Show>
				<Show when={placement() === "before" || placement() === "after"} fallback={<div />}>
					<div class="editor-tree-drop-line" aria-hidden="true"
						style={{ top: placement() === "after" ? (rowHeight - 3) + "px" : "0px" }} />
				</Show>
			</div>
		);
	}

	return (
		<>
			<div class="editor-tree-list" aria-label={props.label}
				onPointerDown={(event: PointerEvent) => {
					if (event.button !== 2 || pointerDragActive() || !props.onBackgroundContextMenu) return;
					event.preventDefault();
					props.onBackgroundContextMenu(event);
				}}
				ref={(node: Element) => { viewport = node; }} onScroll={() => setScrollTop(viewport.scrollTop)}>
				<div class="editor-tree-spacer" style={{ height: (first() * rowHeight) + "px" }} />
				<For each={mountedRows()} fallback={<div />}>
					{row => row.empty
						? <div class="editor-tree-empty" style={{ height: rowHeight + "px" }}>
							<TreeIndent depth={row.depth} />
							<span>{props.emptyBranch}</span>
						</div>
						: <Row {...row} />}
				</For>
				<div class="editor-tree-spacer" style={{ height: ((rows().length - last()) * rowHeight) + "px" }} />
			</div>
		</>
	);
}
