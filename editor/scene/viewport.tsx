import { t } from "../i18n";
import { For, onCleanup, onMount, Show } from "solid-js";
import type { Element, PointerEvent } from "../runtime/vibe-ui";
import { documentError, editor, markDirty, refreshTransform, sceneError, selection, setBrushPreview, viewportId } from "./editor-scene";
import { applyTerrainBrush, terrainBrush } from "./terrain";
import type { TransformDrag, TransformTool } from "./transform-gizmo";
import { setTransformTool, transformTool, viewportInteraction } from "./viewport-state";

const transformTools: readonly { icon: string; label: string; mode?: TransformTool }[] = [
	{ icon: "\uF256", get label() { return t("panView"); }, mode: "view" },
	{ icon: "\uF0B2", get label() { return t("move"); }, mode: "move" },
	{ icon: "\uF01E", get label() { return t("rotate"); }, mode: "rotate" },
	{ icon: "\uF424", get label() { return t("scale"); }, mode: "scale" },
	{ icon: "\uF065", get label() { return t("rectTransform"); } },
	{ icon: "\uF047", get label() { return t("universalTransform"); }, mode: "transform" },
];

function ViewportToolbar() {
	return (
		<div class="viewport-toolbar" role="toolbar" aria-label={t("viewportTools")}>
			<For each={transformTools}>{tool => {
				const active = () => transformTool() === tool.mode;
				return <button class={active() ? "viewport-tool on" : "viewport-tool"} disabled={!tool.mode} title={tool.label}
					aria-label={tool.label} aria-pressed={tool.mode ? active() : undefined}
					onClick={() => {
						if (!tool.mode) return;
						viewportInteraction.cancelDrag?.();
						viewportInteraction.highlightedHandle = undefined;
						setTransformTool(tool.mode);
					}}>{tool.icon}</button>;
			}}</For>
		</div>
	);
}

export function SceneViewport() {
	let viewport!: Element;
	type Transform = { node: Node; drag: TransformDrag; changed: boolean };
	let drag: { id: number; x: number; y: number; pan: boolean; terrain?: Terrain; last?: Vector3; transform?: Transform } | undefined;
	const brushTerrain = () => editor.brushing();
	const endDrag = (cancel = false) => {
		const completed = drag;
		drag = undefined;
		if (completed) viewport.releasePointerCapture(completed.id);
		const transform = completed?.transform;
		if (!transform) return;
		viewportInteraction.cancelDrag = undefined;
		viewportInteraction.highlightedHandle = undefined;
		if (!transform.changed) return;
		if (cancel) {
			transform.node.setLocal(transform.drag.original);
			refreshTransform();
		} else {
			markDirty();
		}
	};

	function gizmoPointer(event: PointerEvent) {
		const rect = viewport.getBoundingClientRect();
		return { rect, pointer: { x: event.clientX - rect.x, y: event.clientY - rect.y } };
	}

	function hit(event: PointerEvent, terrain: Terrain) {
		const rect = viewport.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0 || event.clientX < rect.left || event.clientX >= rect.right ||
			event.clientY < rect.top || event.clientY >= rect.bottom) return;
		return editor.terrainHit(terrain, (event.clientX - rect.x) * 2 / rect.width - 1,
			1 - (event.clientY - rect.y) * 2 / rect.height, rect.width / rect.height);
	}

	function brushAt(event: PointerEvent, terrain: Terrain) {
		const point = hit(event, terrain);
		setBrushPreview(point ? { terrain, point } : undefined);
		if (!drag || drag.terrain !== terrain || drag.id !== event.pointerId) return;
		if (!point) {
			drag.last = undefined;
			return;
		}
		const last = drag.last;
		if (!last) {
			if (applyTerrainBrush(terrain, point.x, point.z)) markDirty();
			drag.last = point;
			return;
		}
		const dx = point.x - last.x, dz = point.z - last.z;
		const step = Math.max(0.2, terrainBrush.radius() * 0.25);
		const count = Math.min(32, Math.floor(Math.hypot(dx, dz) / step));
		if (count < 1) return;
		for (let i = 1; i <= count; i++)
			if (applyTerrainBrush(terrain, last.x + dx * i / count, last.z + dz * i / count)) markDirty();
		drag.last = point;
	}

	onMount(() => {
		const body = globalThis.__vibeUI.document.body;
		const outside = (event: PointerEvent) => {
			if (event.target !== viewport) {
				setBrushPreview(undefined);
				if (!drag?.transform) viewportInteraction.highlightedHandle = undefined;
			}
		};
		body.addEventListener("pointermove", outside);
		onCleanup(() => {
			body.removeEventListener("pointermove", outside);
			endDrag(true);
			viewportInteraction.highlightedHandle = undefined;
			setBrushPreview(undefined);
		});
	});

	return (
		<div class="viewport-frame">
			<div id={viewportId} ref={(node: Element) => { viewport = node; }}
				onPointerDown={(event: PointerEvent) => {
					if (event.button === 2 && drag?.transform) {
						endDrag(true);
						event.preventDefault();
						return;
					}
					if (event.button !== 0 || drag) return;
					const terrain = event.ctrlKey ? undefined : brushTerrain();
					const pan = !event.ctrlKey && transformTool() === "view";
					const { rect, pointer } = gizmoPointer(event);
					const gizmo = !terrain && !event.ctrlKey ? editor.transformGizmo(rect.width, rect.height) : undefined;
					const hit = gizmo?.pick(pointer);
					const active = hit && gizmo?.begin(pointer, hit);
					const node = selection()?.value;
					const transform = active && node ? { node, drag: active, changed: false } : undefined;
					drag = { id: event.pointerId, x: event.clientX, y: event.clientY, terrain, pan, transform };
					viewport.setPointerCapture(event.pointerId);
					event.preventDefault();
					if (transform) {
						viewportInteraction.cancelDrag = () => endDrag(true);
						viewportInteraction.highlightedHandle = hit?.handle.id;
						setBrushPreview(undefined);
					} else if (terrain) brushAt(event, terrain);
				}}
				onPointerMove={(event: PointerEvent) => {
					const { rect, pointer } = gizmoPointer(event);
					if (drag?.id === event.pointerId) {
						if (drag.transform) {
							const transform = drag.transform;
							if (selection()?.value.id() !== transform.node.id()) {
								endDrag(true);
								return;
							}
							const local = transform.drag.update(pointer);
							if (local && (local !== transform.drag.original || transform.changed)) {
								transform.node.setLocal(local);
								transform.changed = local !== transform.drag.original;
								refreshTransform();
							}
						} else if (drag.terrain) {
							if (drag.terrain === brushTerrain()) brushAt(event, drag.terrain);
						} else {
							setBrushPreview(undefined);
							const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
							if (drag.pan) editor.pan(dx, dy, rect.height);
							else editor.orbit(dx, dy);
							drag.x = event.clientX;
							drag.y = event.clientY;
						}
					} else {
						const terrain = brushTerrain();
						if (terrain) brushAt(event, terrain);
						viewportInteraction.highlightedHandle = terrain || event.ctrlKey ? undefined :
							editor.transformGizmo(rect.width, rect.height)?.pick(pointer)?.handle.id;
					}
				}}
				onPointerUp={(event: PointerEvent) => { if (event.button === 0) endDrag(); }}
				onPointerCancel={() => { endDrag(true); setBrushPreview(undefined); viewportInteraction.highlightedHandle = undefined; }}
				onWheel={event => {
					if (!drag?.transform) {
						setBrushPreview(undefined);
						editor.zoom(event.deltaY);
					}
					event.preventDefault();
				}} />
			<ViewportToolbar />
			<Show when={documentError() || sceneError() || (brushTerrain() ? t("terrainBrushHint") : "")}>
				{status => <div class="viewport-status">
					<span class={documentError() || sceneError() ? "editor-error" : ""}>{status()}</span>
				</div>}
			</Show>
		</div>
	);
}
