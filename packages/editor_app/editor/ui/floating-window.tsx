import { t } from "../i18n";
import { text } from "../text";
import { For, Show, createMemo, createSignal, onCleanup, onMount, type JSX } from "solid-js";
import type { Element, PointerEvent } from "../runtime/nb3d-ui";
import {
	activateDockTab, focusDockContent, dockGuides, dockLayout, finishDock, previewRect, registerDockWindow, resizeDock,
	maximizeWindow, maximizedWindow, setDockArea, updateDockDrag, type Divider, type Guide, type Point, type Rect,
} from "./docking";
import { cancelPointerDrag, pointerDragActive, startPointerDrag } from "./drag";
import { activateWindow } from "./window";

const positions = new Map<string, Point>();
const windows = new Map<string, { panel: Element; title: () => string; setPosition: (point: Point) => void; dockOnly?: boolean }>();
const arrows = { left: "\uF060", right: "\uF061", top: "\uF062", bottom: "\uF063", center: "\uF0C8" } as const;

let layer: Element;
let draggingWindow: string | undefined;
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
	const work = globalThis.__nb3dUI.document.getElementById("dock-area")?.getBoundingClientRect() ?? viewport;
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
	focusDockContent(id);
}

function layerPoint(event: PointerEvent) {
	const viewport = layer.getBoundingClientRect();
	return { x: event.clientX - viewport.x, y: event.clientY - viewport.y };
}

// Tab selection replaces the pressed element, so match completed clicks by window ID.
let lastTitleClick: (Point & { id: string; time: number }) | undefined;

function titleClick(id: string, x: number, y: number) {
	const time = performance.now();
	const last = lastTitleClick;
	if (last?.id === id && time - last.time <= 400 && Math.hypot(x - last.x, y - last.y) < 5) {
		lastTitleClick = undefined;
		maximizeWindow(maximizedWindow() === id ? undefined : id);
		focusDockContent(id);
	} else lastTitleClick = { id, x, y, time };
}

function startDrag(event: PointerEvent, id: string, anchor: Element) {
	const window = windows.get(id);
	if (event.button !== 0 || !window || pointerDragActive()) return;
	measureLayer();
	const { clientX, clientY } = event;
	const bounds = anchor.getBoundingClientRect();
	const offset = { x: event.clientX - bounds.x, y: event.clientY - bounds.y };
	const fraction = bounds.width ? offset.x / bounds.width : 0;
	const original = positions.get(id);
	const docked = dockLayout().panes.some(pane => pane.tabs.includes(id));
	if (!startPointerDrag(event, layer, {
		start(pointer) {
			if (maximizedWindow()) return;
			updateDockDrag(id, layerPoint(pointer), true);
			if (docked) offset.x = window.panel.getBoundingClientRect().width * fraction;
		},
		move(pointer) {
			if (maximizedWindow()) return;
			const point = layerPoint(pointer);
			const position = { x: point.x - offset.x, y: point.y - offset.y };
			positions.set(id, position);
			window.setPosition(position);
			updateDockDrag(id, point, pointer.ctrlKey);
		},
		finish(committed, moved) {
			if (!committed && moved && original) {
				positions.set(id, original);
				window.setPosition(original);
			}
			finishDock(committed && moved, window.dockOnly);
			draggingWindow = undefined;
			if (committed && !moved) titleClick(id, clientX, clientY);
			else lastTitleClick = undefined;
		},
	})) return;
	draggingWindow = id;
	selectTab(id);
	event.preventDefault();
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
		const { document } = globalThis.__nb3dUI;
		const fit = () => { measureLayer(); };
		fit();
		document.body.addEventListener("resize", fit);
		onCleanup(() => {
			cancelPointerDrag(layer);
			document.body.removeEventListener("resize", fit);
		});
	});
	return (
		<>
			{/* Solid clears the list container when the last divider disappears. Keep manually mounted panels separate. */}
			<div id="dock-dividers">
				<For each={layout().dividers.map(divider => divider.key)}>{key => {
					const divider = () => layout().dividers.find(item => item.key === key);
					return (
						<Show when={divider()}>{item => (
							<div id={key}
								class={`dock-divider dock-divider-${item().axis}${activeDivider() === key ? " dock-divider-active" : ""}`}
								style={rectangleStyle(item().rect)}
								onPointerDown={(event: PointerEvent) => {
									const divider = item();
									startPointerDrag(event, layer, {
										threshold: 0,
										start: () => setActiveDivider(key),
										move: pointer => resizeDock(divider, layerPoint(pointer)),
										finish: () => setActiveDivider(undefined),
									});
								}}>
								<div class="dock-divider-line" />
							</div>
						)}</Show>
					);
				}}</For>
			</div>
			<div id="floating-windows" ref={(node: Element) => { layer = node; }} />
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
	titleAction?: JSX.Element;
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
				: pane() || maximizedWindow() ? "panel floating-window dock-hidden"
				: "panel floating-window undocked-window" + (activeWindow() === id ? " floating-window-active" : "")}
			style={rectangleStyle(pane()?.rect ?? position())}
			onPointerDown={(event: PointerEvent) => { if (event.button === 0 && !pointerDragActive()) raise(id); }}>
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
				{props.titleAction}
				<Show when={props.close}>
					<button class="window-close" aria-label={t(text.closeWindow)} title={t(text.closeWindow)} onClick={() => props.close?.()}>×</button>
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
			if (draggingWindow === id) cancelPointerDrag(layer);
			if (lastTitleClick?.id === id) lastTitleClick = undefined;
			registerDockWindow(id, false);
			windows.delete(id);
			if (activeWindow() === id) setActiveWindow(undefined);
			layer.removeChild(panel);
		});
	});

	// The native renderer mounts the panel into the shared window layer.
	return null;
}
