import { t } from "../i18n";
import { text } from "../text";
import { For, onCleanup, onMount, Show } from "solid-js";
import { LayerMaskField } from "../inspector/layers";
import { assetDragFormat } from "../assets/drag";
import { cancelPointerDrag, pointerDragActive, registerDropTarget, startPointerDrag } from "../ui/drag";
import type { Element, PointerEvent } from "../runtime/nb3d-ui";
import { document, documentError, editor, markDirty, sceneError, selection, setBrushPreview, viewportId } from "./editor-scene";
import { terrainTools } from "./terrain-tools";
import type { TransformDrag, TransformTool } from "./transform-gizmo";
import { setTransformTool, transformTool, viewportInteraction } from "./viewport-state";

const transformTools: readonly { icon: string; label: string; mode?: TransformTool }[] = [
	{ icon: "\uF256", get label() { return t(text.panView); }, mode: "view" },
	{ icon: "\uF0B2", get label() { return t(text.move); }, mode: "move" },
	{ icon: "\uF01E", get label() { return t(text.rotate); }, mode: "rotate" },
	{ icon: "\uF424", get label() { return t(text.scale); }, mode: "scale" },
	{ icon: "\uF065", get label() { return t(text.rectTransform); } },
	{ icon: "\uF047", get label() { return t(text.universalTransform); }, mode: "transform" },
];

function ViewportToolbar() {
	return (
		<div class="viewport-toolbar" role="toolbar" aria-label={t(text.viewportTools)}>
			<For each={transformTools}>{tool => {
				const active = () => transformTool() === tool.mode;
				return <button class={active() ? "viewport-tool on" : "viewport-tool"} disabled={!tool.mode} title={tool.label}
					aria-label={tool.label} aria-pressed={tool.mode ? active() : undefined}
					onClick={() => {
						if (!tool.mode) return;
						cancelPointerDrag();
						viewportInteraction.highlightedHandle = undefined;
						setTransformTool(tool.mode);
					}}>{tool.icon}</button>;
			}}</For>
			<LayerMaskField camera={editor.sceneCamera} scene />
		</div>
	);
}

export function SceneViewport() {
	let viewport!: Element;
	type Transform = { node: Node; drag: TransformDrag; changed: boolean };
	let drag: { x: number; y: number; pan: boolean; terrain?: Component; last?: Vector3; transform?: Transform } | undefined;
	const brushTerrain = () => editor.brushing();
	const terrainHint = () => terrainTools.placement?.active() ? terrainTools.placement.hint() : t(text.terrainBrushHint);
	const endDrag = (committed: boolean) => {
		const completed = drag;
		drag = undefined;
		const transform = completed?.transform;
		if (!transform) return;
		viewportInteraction.highlightedHandle = undefined;
		if (!transform.changed) return;
		if (!committed) {
			transform.node.setLocal(transform.drag.original);
		} else {
			markDirty();
		}
	};

	function gizmoPointer(event: PointerEvent) {
		const rect = viewport.getBoundingClientRect();
		return { rect, pointer: { x: event.clientX - rect.x, y: event.clientY - rect.y } };
	}

	function hitTerrain(event: PointerEvent, terrain: Component) {
		const rect = viewport.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0 || event.clientX < rect.left || event.clientX >= rect.right ||
			event.clientY < rect.top || event.clientY >= rect.bottom) return;
		return editor.terrainHit(terrain, (event.clientX - rect.x) * 2 / rect.width - 1,
			1 - (event.clientY - rect.y) * 2 / rect.height, rect.width / rect.height);
	}

	function brushAt(event: PointerEvent, terrain: Component) {
		const target = hitTerrain(event, terrain);
		const point = target instanceof Node ? undefined : target;
		setBrushPreview(point ? { terrain, point } : undefined);
		if (!drag || drag.terrain !== terrain) return;
		if (!point) {
			drag.last = undefined;
			return;
		}
		const shift = Input.isKeyDown(KeyCode.LeftShift) || Input.isKeyDown(KeyCode.RightShift);
		const last = drag.last;
		if (!last) {
			if (terrainTools.apply(terrain, point.x, point.z, shift)) markDirty();
			drag.last = point;
			return;
		}
		const dx = point.x - last.x, dz = point.z - last.z;
		const step = Math.max(0.2, terrainTools.brush.radius() * 0.25);
		const count = Math.min(32, Math.floor(Math.hypot(dx, dz) / step));
		if (count < 1) return;
		for (let i = 1; i <= count; i++)
			if (terrainTools.apply(terrain, last.x + dx * i / count, last.z + dz * i / count, shift)) markDirty();
		drag.last = point;
	}

	onMount(() => {
		viewport.setViewport(app.mainViewport());
		const body = globalThis.__nb3dUI.document.body;
		const outside = (event: PointerEvent) => {
			if (event.target !== viewport) {
				setBrushPreview(undefined);
				if (!drag?.transform) viewportInteraction.highlightedHandle = undefined;
			}
		};
		body.addEventListener("pointermove", outside);
		onCleanup(registerDropTarget(viewport, assetDragFormat, {
			resolve: (source, { pointer }) => {
				const root = document().root;
				if (!editor.canDropModel(source, root)) return;
				const { rect, pointer: cursor } = gizmoPointer(pointer);
				if (rect.width <= 0 || rect.height <= 0) return;
				return { action: "link", run: () => {
					const point = editor.modelDropPoint(cursor.x * 2 / rect.width - 1,
						1 - cursor.y * 2 / rect.height, rect.width / rect.height);
					editor.dropModel(source, root, root.childCount(), point);
				} };
			},
		}));
		onCleanup(() => {
			viewport.setViewport();
			body.removeEventListener("pointermove", outside);
			cancelPointerDrag(viewport);
			viewportInteraction.highlightedHandle = undefined;
			setBrushPreview(undefined);
		});
	});

	function moveDrag(event: PointerEvent, final: boolean) {
		if (!drag || final) return;
		const { rect, pointer } = gizmoPointer(event);
		if (drag.transform) {
			const transform = drag.transform;
			if (selection()?.id() !== transform.node.id()) {
				cancelPointerDrag(viewport);
				return;
			}
			const local = transform.drag.update(pointer);
			if (local && (local !== transform.drag.original || transform.changed)) {
				transform.node.setLocal(local);
				transform.changed = local !== transform.drag.original;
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
	}

	return (
		<div class="viewport-frame">
			<div id={viewportId} ref={(node: Element) => { viewport = node; }}
				onPointerDown={(event: PointerEvent) => {
					if (event.button === 2 && drag?.transform) {
						cancelPointerDrag(viewport);
						event.preventDefault();
						return;
					}
					if (event.button !== 0 || pointerDragActive()) return;
					const terrain = event.ctrlKey ? undefined : brushTerrain();
					const placement = terrainTools.placement;
					if (terrain && placement?.active()) {
						const target = hitTerrain(event, terrain);
						if (target) startPointerDrag(event, viewport, {
							move: () => {},
							finish: (committed, moved) => {
								if (!committed || moved || !placement.active() || terrain !== brushTerrain()) return;
								setBrushPreview(undefined);
								placement.activate(terrain, target);
							},
						});
						return;
					}
					const pan = !event.ctrlKey && transformTool() === "view";
					const { rect, pointer } = gizmoPointer(event);
					const gizmo = !terrain && !event.ctrlKey ? editor.transformGizmo(rect.width, rect.height) : undefined;
					const hit = gizmo?.pick(pointer);
					const active = hit && gizmo?.begin(pointer, hit);
					const node = selection();
					const transform = active && node ? { node, drag: active, changed: false } : undefined;
					startPointerDrag(event, viewport, {
						threshold: 0,
						start: pointer => {
							drag = { x: pointer.clientX, y: pointer.clientY, terrain, pan, transform };
							if (transform) {
								viewportInteraction.highlightedHandle = hit?.handle.id;
								setBrushPreview(undefined);
							} else if (terrain) brushAt(pointer, terrain);
						},
						move: moveDrag,
						finish: committed => {
							endDrag(committed);
							if (!committed) {
								setBrushPreview(undefined);
								viewportInteraction.highlightedHandle = undefined;
							}
						},
					});
				}}
				onPointerMove={(event: PointerEvent) => {
					if (drag) return;
					const { rect, pointer } = gizmoPointer(event);
					const terrain = brushTerrain();
					if (terrain) brushAt(event, terrain);
					viewportInteraction.highlightedHandle = terrain || event.ctrlKey ? undefined :
						editor.transformGizmo(rect.width, rect.height)?.pick(pointer)?.handle.id;
				}}
				onWheel={event => {
					if (!drag?.transform) {
						setBrushPreview(undefined);
						editor.zoom(event.deltaY);
					}
					event.preventDefault();
				}} />
			<ViewportToolbar />
			<Show when={documentError() || sceneError() || (brushTerrain() ? terrainHint() : undefined)} fallback={<div />}>
				{status => <div class="viewport-status">
					<span class={documentError() || sceneError() ? "editor-error" : ""}>{status()}</span>
				</div>}
			</Show>
		</div>
	);
}
