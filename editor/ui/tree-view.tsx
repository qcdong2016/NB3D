import { t } from "../i18n";
import { createEffect, createMemo, createSelector, createSignal, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import type { Element, PointerEvent } from "../runtime/vibe-ui";

export interface TreeItem<T> {
	key: string;
	label: string;
	value: T;
	children?: () => TreeItem<T>[];
}

interface TreeViewProps<T> {
	items: readonly TreeItem<T>[];
	label: string;
	selectedKey?: string;
	onSelect: (item: TreeItem<T>) => void;
	onDoubleClick?: (item: TreeItem<T>) => void;
	renderIcon: (item: TreeItem<T>, expanded: boolean) => JSX.Element;
	highlightRow?: (item: TreeItem<T>, expanded: boolean) => boolean;
	emptyBranch?: string;
	expandInitially?: readonly string[];
	expandRequest?: { key: string; ancestors?: readonly string[] };
	onContextMenu?: (item: TreeItem<T>, event: PointerEvent) => void;
	onBackgroundContextMenu?: (event: PointerEvent) => void;
	drag?: {
		canDrag: (item: TreeItem<T>) => boolean;
		reorder?: {
			insideOnly?: boolean;
			canDrop: (source: TreeItem<T>, target: TreeItem<T>, placement: TreeDropPlacement) => boolean;
			drop: (source: TreeItem<T>, target: TreeItem<T>, placement: TreeDropPlacement) => boolean;
		};
		findDrop?: (item: TreeItem<T>, event: PointerEvent) => (() => void) | undefined;
		onEnd?: () => void;
		allowPreviewOverflow?: boolean;
	};
}

export type TreeDropPlacement = "before" | "inside" | "after";

type TreeRow<T> = { item: TreeItem<T>; depth: number; empty?: true };

interface DragPreview<T> {
	item: TreeItem<T>;
	left: number;
	top: number;
	valid: boolean;
}

const previewWidth = 192;
const previewHeight = 26;
const previewOffset = 12;

function DragPreviewLayer<T>(props: {
	preview: DragPreview<T> | undefined;
	icon: TreeViewProps<T>["renderIcon"];
}) {
	const layer = (
		<div class="editor-tree-drag-layer">
			<Show when={props.preview}>{preview => (
				<div id="editor-tree-drag-preview" class={preview().valid ? "editor-tree-drag-preview" : "editor-tree-drag-preview editor-tree-drag-invalid"}
					style={{ left: preview().left + "px", top: preview().top + "px",
						width: previewWidth + "px", height: previewHeight + "px" }} aria-hidden="true">
					{props.icon(preview().item, false)}
					<span class="editor-tree-drag-label">{preview().item.label}</span>
				</div>
			)}</Show>
		</div>
	) as unknown as Element;
	onMount(() => {
		const host = globalThis.__vibeUI.document.getElementById("editor-overlays");
		if (!host) return;
		host.appendChild(layer);
		onCleanup(() => host.removeChild(layer));
	});
	return null;
}

const rowHeight = 19;
const overscan = 6;
const indent = (depth: number) => 4 + depth * 14;

function TreeIndent(props: { depth: number }) {
	return <div class="editor-tree-indent" style={{ width: indent(props.depth) + "px" }} />;
}

export function TreeView<T>(props: TreeViewProps<T>) {
	const [expanded, setExpanded] = createSignal(new Set([...props.items.map(item => item.key), ...(props.expandInitially ?? [])]));
	const isExpanded = createSelector(expanded, (key: string, keys) => keys.has(key));
	const isSelected = createSelector(() => props.selectedKey);
	const [scrollTop, setScrollTop] = createSignal(0);
	const [viewportRows, setViewportRows] = createSignal(48);
	const [dropTarget, setDropTarget] = createSignal<{ key: string; placement: TreeDropPlacement }>();
	const [preview, setPreview] = createSignal<DragPreview<T>>();
	const childCache = new WeakMap<TreeItem<T>, TreeItem<T>[]>();
	const rowCache = new WeakMap<TreeItem<T>, TreeRow<T>>();
	let viewport!: Element;
	let drag: { item: TreeItem<T>; id: number; x: number; y: number; moving: boolean; onEnd?: () => void } | undefined;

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
		const body = globalThis.__vibeUI.document.body;
		const measure = () => setViewportRows(Math.max(1, Math.ceil(body.getBoundingClientRect().height / rowHeight)));
		measure();
		body.addEventListener("resize", measure);
		onCleanup(() => body.removeEventListener("resize", measure));
		onCleanup(cancelDrag);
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
			if (!item.children || !openKeys.has(item.key)) return;
			let children = childCache.get(item);
			if (!children) {
				children = item.children();
				childCache.set(item, children);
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

	function toggle(item: TreeItem<T>) {
		setExpanded(previous => {
			const next = new Set(previous);
			if (next.delete(item.key)) childCache.delete(item);
			else next.add(item.key);
			return next;
		});
	}

	function dragOver(event: PointerEvent, scroll: boolean) {
		if (!drag || drag.id !== event.pointerId || !props.drag) return;
		if (!drag.moving && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
		drag.moving = true;
		const source = drag.item;
		const reorder = props.drag.reorder;
		let target: { item: TreeItem<T>; placement: TreeDropPlacement } | undefined;
		const rect = viewport.getBoundingClientRect();
		const x = event.clientX, y = event.clientY;
		if (reorder && x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom) {
			if (scroll && (y < rect.top + rowHeight || y > rect.bottom - rowHeight)) {
				const step = y < rect.top + rowHeight ? -rowHeight : rowHeight;
				viewport.scrollTo({ top: viewport.scrollTop + step });
				setScrollTop(viewport.scrollTop);
			}
			const position = y - rect.top + viewport.scrollTop;
			const row = rows()[Math.floor(position / rowHeight)];
			if (row && !row.empty) {
				const fraction = position % rowHeight / rowHeight;
				const placement = reorder.insideOnly ? "inside" : fraction < 0.25 ? "before" : fraction > 0.75 ? "after" : "inside";
				if (reorder.canDrop(source, row.item, placement)) target = { item: row.item, placement };
			}
		}
		setDropTarget(target ? { key: target.item.key, placement: target.placement } : undefined);
		const destination = target;
		const drop = destination && reorder ? () => {
			if (reorder.drop(source, destination.item, destination.placement) && destination.placement === "inside")
				expand(destination.item.key);
		} : props.drag.findDrop?.(source, event);
		if (!scroll) return drop;
		const frame = globalThis.__vibeUI.document.body.getBoundingClientRect();
		const relativeX = x - frame.left, relativeY = y - frame.top;
		const allowOverflow = props.drag.allowPreviewOverflow;
		const left = allowOverflow || relativeX + previewWidth + previewOffset <= frame.width
			? relativeX + previewOffset : relativeX - previewWidth - previewOffset;
		const top = allowOverflow || relativeY + previewHeight + previewOffset <= frame.height
			? relativeY + previewOffset : relativeY - previewHeight - previewOffset;
		setPreview({
			item: source,
			left: allowOverflow ? left : Math.max(0, left),
			top: allowOverflow ? top : Math.max(0, top),
			valid: Boolean(drop),
		});
	}

	function cancelDrag() {
		if (drag) {
			viewport.releasePointerCapture(drag.id);
			drag.onEnd?.();
		}
		drag = undefined;
		setDropTarget(undefined);
		setPreview(undefined);
	}

	function finishDrag(event: PointerEvent) {
		if (!drag || event.button !== 0 || event.pointerId !== drag.id) return;
		const drop = dragOver(event, false);
		const { item, moving } = drag;
		event.preventDefault();
		cancelDrag();
		if (!moving) props.onSelect(item);
		else drop?.();
	}

	function Row(row: TreeRow<T>) {
		let button!: Element;
		const item = row.item;
		const isBranch = Boolean(item.children);
		const open = () => isBranch && isExpanded(item.key);
		const selected = () => isSelected(item.key);
		const arrow = () => open() ? "\uF0D7" : "\uF0DA";
		const expandedState = () => open() ? "true" : "false";
		const placement = () => dropTarget()?.key === item.key ? dropTarget()?.placement : undefined;
		const highlighted = () => props.highlightRow?.(item, open());
		return (
			<div class="editor-tree-item" style={{ height: rowHeight + "px" }} onPointerDown={(event: PointerEvent) => {
				if (event.button !== 2 || !props.onContextMenu || drag) return;
				event.preventDefault();
				event.stopPropagation();
				props.onContextMenu(item, event);
			}}>
				<button class={`editor-tree-row${selected() ? " editor-tree-selected" : ""}${highlighted() ? " editor-tree-refreshed" : ""}${placement() === "inside" ? " editor-tree-drop-inside" : ""}`}
					ref={(node: Element) => { button = node; }}
					data-tree-key={item.key} title={item.label}
					aria-pressed={selected() ? "true" : "false"}
					onPointerDown={(event: PointerEvent) => {
						if (event.button === 0 && !drag && props.drag?.canDrag(item)) {
							drag = {
								item, id: event.pointerId, x: event.clientX, y: event.clientY,
								moving: false, onEnd: props.drag.onEnd,
							};
							button.focus();
							viewport.setPointerCapture(event.pointerId);
							event.preventDefault();
						}
					}}
					onClick={() => props.onSelect(item)}
					onDblClick={() => props.onDoubleClick?.(item)}>
					<TreeIndent depth={row.depth} />
					<span class="editor-tree-arrow" aria-hidden="true" style={{ width: rowHeight + "px" }} />
					{props.renderIcon(item, open())}
					<span class="editor-tree-name">{item.label}</span>
				</button>
				<Show when={isBranch} fallback={<div />}>
					<button class="editor-tree-toggle" style={{ left: (indent(row.depth) + 5) + "px", width: rowHeight + "px" }}
						aria-label={open() ? t("collapse") : t("expand")} aria-expanded={expandedState()}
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
					if (event.button !== 2 || drag || !props.onBackgroundContextMenu) return;
					event.preventDefault();
					props.onBackgroundContextMenu(event);
				}}
				onPointerMove={(event: PointerEvent) => dragOver(event, true)} onPointerUp={finishDrag}
				onPointerCancel={cancelDrag}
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
			<Show when={props.drag}><DragPreviewLayer preview={preview()} icon={props.renderIcon} /></Show>
		</>
	);
}
