import { t } from "../i18n";
import { For, Show, createMemo, createSignal, onCleanup, onMount, type JSX } from "solid-js";
import type { Element, PointerEvent } from "../runtime/vibe-ui";
import {
	activateDockTab, dockGuides, dockLayout, finishDock, previewRect, registerDockWindow, resizeDock,
	setDockArea, updateDockDrag, type Divider, type Guide, type Point, type Rect,
} from "./docking";
import { activateWindow } from "./window";

const positions = new Map<string, Point>();
const windows = new Map<string, { panel: Element; title: () => string; setPosition: (point: Point) => void; dockOnly?: boolean }>();
const arrows = { left: "\uF060", right: "\uF061", top: "\uF062", bottom: "\uF063", center: "\uF0C8" } as const;

let layer: Element;
let drag: {
	id: string; pointer: number; start: Point; offset: Point; fraction: number;
	docked: boolean; moving: boolean; original?: Point;
} | undefined;
let resize: { pointer: number; divider: Divider } | undefined;
const [activeDivider, setActiveDivider] = createSignal<string>();
const [activeWindow, setActiveWindow] = createSignal<string>();

function rectangleStyle(rect: Point | Rect) {
	return {
		left: rect.x + "px",
		top: rect.y + "px",
		width: "width" in rect ? rect.width + "px" : undefined,
		height: "height" in rect ? rect.height + "px" : undefined,
	};
}

function measureLayer() {
	const viewport = layer.getBoundingClientRect();
	const work = globalThis.__vibeUI.document.getElementById("dock-area")?.getBoundingClientRect() ?? viewport;
	setDockArea(work.width > 0 && work.height > 0 ? {
		x: work.x - viewport.x, y: work.y - viewport.y, width: work.width, height: work.height,
	} : undefined);
	return viewport;
}

function raise(id: string) {
	const panel = windows.get(id)?.panel;
	if (panel?.nextSibling) layer.appendChild(panel);
	setActiveWindow(id);
	activateWindow(id);
}

function selectTab(id: string) {
	activateDockTab(id);
	raise(id);
}

function startDrag(event: PointerEvent, id: string, anchor: Element) {
	if (event.button !== 0 || drag || resize) return;
	measureLayer();
	const bounds = anchor.getBoundingClientRect();
	const offset = { x: event.clientX - bounds.x, y: event.clientY - bounds.y };
	drag = {
		id, pointer: event.pointerId, start: { x: event.clientX, y: event.clientY },
		offset, fraction: bounds.width ? offset.x / bounds.width : 0, original: positions.get(id),
		docked: dockLayout().panes.some(pane => pane.tabs.includes(id)), moving: false,
	};
	selectTab(id);
	layer.setPointerCapture(event.pointerId);
	event.preventDefault();
}

function move(event: PointerEvent) {
	if (resize?.pointer === event.pointerId) {
		const viewport = layer.getBoundingClientRect();
		resizeDock(resize.divider, { x: event.clientX - viewport.x, y: event.clientY - viewport.y });
		return;
	}
	if (drag?.pointer !== event.pointerId) return;
	const window = windows.get(drag.id);
	if (!window) return;
	if (!drag.moving) {
		if (Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) < 5) return;
		drag.moving = true;
		const viewport = layer.getBoundingClientRect();
		updateDockDrag(drag.id, { x: event.clientX - viewport.x, y: event.clientY - viewport.y }, true);
		if (drag.docked) drag.offset.x = window.panel.getBoundingClientRect().width * drag.fraction;
	}
	const viewport = layer.getBoundingClientRect();
	const point = { x: event.clientX - viewport.x, y: event.clientY - viewport.y };
	const position = { x: point.x - drag.offset.x, y: point.y - drag.offset.y };
	positions.set(drag.id, position);
	window.setPosition(position);
	updateDockDrag(drag.id, point, event.ctrlKey);
}

function finish(pointer: number, commit: boolean) {
	if (resize?.pointer === pointer) {
		resize = undefined;
		setActiveDivider(undefined);
		layer.releasePointerCapture(pointer);
	} else if (drag?.pointer === pointer) {
		if (!commit && drag.original) {
			positions.set(drag.id, drag.original);
			windows.get(drag.id)?.setPosition(drag.original);
		}
		finishDock(commit && drag.moving, windows.get(drag.id)?.dockOnly);
		drag = undefined;
		layer.releasePointerCapture(pointer);
	}
}

function guideLabel(guide: Guide) {
	const marker = guide.key.startsWith("edge-") ? guide.key.slice(5) as keyof typeof arrows : guide.direction;
	return arrows[marker];
}

export function WindowLayer() {
	const layout = createMemo(() => dockLayout());
	const overlay = createMemo(() => dockGuides(layout().panes));
	const preview = createMemo(() => previewRect(overlay().target));
	onMount(() => {
		layer.addEventListener("pointermove", move);
		layer.addEventListener("pointerup", event => {
			if (event.button !== 0) return;
			move(event);
			finish(event.pointerId, true);
		});
		layer.addEventListener("pointercancel", event => finish(event.pointerId, false));
		const { document } = globalThis.__vibeUI;
		const fit = () => { measureLayer(); };
		document.body.addEventListener("resize", fit);
		onCleanup(() => document.body.removeEventListener("resize", fit));
	});
	return (
		<>
			<div id="floating-windows" ref={(node: Element) => { layer = node; }}>
				<For each={layout().dividers.map(divider => divider.key)}>{key => {
					const divider = () => layout().dividers.find(item => item.key === key);
					return (
						<Show when={divider()}>{item => (
							<div id={key}
								class={`dock-divider dock-divider-${item().axis}${activeDivider() === key ? " dock-divider-active" : ""}`}
								style={rectangleStyle(item().rect)}
								onPointerDown={(event: PointerEvent) => {
									if (event.button !== 0 || drag || resize) return;
									resize = { pointer: event.pointerId, divider: item() };
									setActiveDivider(key);
									layer.setPointerCapture(event.pointerId);
									event.preventDefault();
								}}>
								<div class="dock-divider-line" />
							</div>
						)}</Show>
					);
				}}</For>
			</div>
			<Show when={preview()}>{rect => (
				<div id="dock-preview" style={rectangleStyle(rect())} />
			)}</Show>
			<For each={overlay().guides.map(guide => guide.key)}>{key => {
				const guide = () => overlay().guides.find(item => item.key === key);
				return (
					<Show when={guide()}>{item => (
						<div class={key === overlay().target?.key ? "dock-guide dock-guide-active" : "dock-guide"}
							id={"dock-guide-" + key} style={rectangleStyle(item().rect)}>
							<span>{guideLabel(item())}</span>
						</div>
					)}</Show>
				);
			}}</For>
		</>
	);
}

export function FloatingWindow(props: {
	id: string;
	title: string;
	dockOnly?: boolean;
	x?: number;
	y?: number;
	close?: () => void;
	children?: JSX.Element;
}) {
	const id = props.id;
	const initial = { x: props.x ?? 12, y: props.y ?? 48 };
	const [position, setPosition] = createSignal(positions.get(id) ?? initial);
	const pane = createMemo(() => dockLayout().panes.find(item => item.tabs.includes(id)));
	const panel = (
		<ui-canvas id={id}
			class={pane()?.active === id ? "panel floating-window docked-window"
				: pane() ? "panel floating-window dock-hidden"
				: activeWindow() === id ? "panel floating-window floating-window-active" : "panel floating-window"}
			style={rectangleStyle(pane()?.rect ?? position())}
			onPointerDown={(event: PointerEvent) => { if (event.button === 0 && !drag) raise(id); }}>
			<div class="window-titlebar"
				onPointerDown={(event: PointerEvent) => {
					if (event.target.tagName !== "button" && event.target.tagName !== "input") startDrag(event, id, panel);
				}}>
				<Show when={pane()?.active === id ? pane() : undefined} fallback={<span class="window-caption">{props.title}</span>}>
					{group => (
						<div class="dock-tabs">
							<For each={group().tabs}>{tab => (
								<button id={"dock-tab-" + tab} class={tab === id ? "dock-tab dock-tab-active" : "dock-tab"}
									onPointerDown={(event: PointerEvent) => startDrag(event, tab, panel)}
									onClick={() => selectTab(tab)}>
									<div class="dock-tab-accent" />
									<span>{windows.get(tab)?.title() ?? tab}</span>
								</button>
							)}</For>
						</div>
					)}
				</Show>
				<Show when={props.close}>
					<button class="window-close" aria-label={t("closeWindow")} title={t("closeWindow")} onClick={() => props.close?.()}>×</button>
				</Show>
			</div>
			<div class="panel-rule window-title-rule" />
			<div class="window-content">{props.children}</div>
		</ui-canvas>
	) as unknown as Element;

	onMount(() => {
		layer.appendChild(panel);
		windows.set(id, { panel, title: () => props.title, setPosition, dockOnly: props.dockOnly });
		registerDockWindow(id, true);
		const viewport = measureLayer();
		const bounds = panel.getBoundingClientRect();
		// A fully off-screen floating window can be recovered by reopening it.
		if (!pane() && (bounds.right <= viewport.x || bounds.left >= viewport.right ||
			bounds.top + 28 <= viewport.y || bounds.top >= viewport.bottom)) setPosition(initial);
		positions.set(id, position());
		onCleanup(() => {
			if (drag?.id === id) finish(drag.pointer, false);
			registerDockWindow(id, false);
			windows.delete(id);
			if (activeWindow() === id) setActiveWindow(undefined);
			layer.removeChild(panel);
		});
	});

	// The native renderer mounts the panel into the shared window layer.
	return null;
}
