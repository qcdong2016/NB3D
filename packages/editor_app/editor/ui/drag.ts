import { createSignal, type JSX } from "solid-js";
import type { Element, PointerEvent } from "../runtime/nb3d-ui";

export interface DragFormat<T> {
	readonly mime: `application/x-nb3d-${string}`;
	readonly valueType?: T;
}

export function dragFormat<T>(mime: DragFormat<T>["mime"]): DragFormat<T> {
	return { mime };
}

export class DragData {
	private readonly values = new Map<string, unknown>();

	set<T>(format: DragFormat<T>, value: NoInfer<T>) {
		this.values.set(format.mime, value);
		return this;
	}

	get<T>(format: DragFormat<T>): T | undefined {
		return this.values.get(format.mime) as T | undefined;
	}
}

export type DragAction = "move" | "copy" | "link";
export type DropFeedback = "accepted" | "rejected" | undefined;
export interface DragMeta {
	data: DragData;
	actions: readonly DragAction[];
	label: string;
	icon?: () => JSX.Element;
	hotspot?: { x: number; y: number };
}

interface PointerDragOptions {
	button?: number;
	threshold?: number;
	start?: (event: PointerEvent) => void;
	move: (event: PointerEvent, final: boolean) => void;
	finish?: (committed: boolean, moved: boolean) => void;
}

interface PointerDrag {
	capture: Element;
	pointer: number;
	x: number;
	y: number;
	moved: boolean;
	options: PointerDragOptions;
}

let current: PointerDrag | undefined;

export function pointerDragActive(capture?: Element) {
	return Boolean(current && (!capture || current.capture === capture));
}

export function startPointerDrag(event: PointerEvent, capture: Element, options: PointerDragOptions) {
	if (event.button !== (options.button ?? 0) || current) return false;
	const moved = options.threshold === 0;
	current = { capture, pointer: event.pointerId, x: event.clientX, y: event.clientY, moved, options };
	capture.setPointerCapture(event.pointerId);
	if (moved) {
		event.preventDefault();
		options.start?.(event);
	}
	return true;
}

function finishPointerDrag(committed: boolean) {
	const drag = current;
	if (!drag) return false;
	current = undefined;
	drag.capture.releasePointerCapture(drag.pointer);
	drag.options.finish?.(committed, drag.moved);
	return drag.moved;
}

export function cancelPointerDrag(capture?: Element) {
	return pointerDragActive(capture) && finishPointerDrag(false);
}

function advance(event: PointerEvent, final: boolean) {
	const drag = current;
	if (!drag || event.pointerId !== drag.pointer) return;
	if (!drag.moved) {
		if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < (drag.options.threshold ?? 5)) return;
		drag.moved = true;
		drag.options.start?.(event);
	}
	if (current === drag) drag.options.move(event, final);
}

export function mountDragInput(body: Element) {
	const move = (event: PointerEvent) => advance(event, false);
	const up = (event: PointerEvent) => {
		const drag = current;
		if (!drag || event.button !== (drag.options.button ?? 0) || event.pointerId !== drag.pointer) return;
		advance(event, true);
		if (drag.moved) event.preventDefault();
		if (current === drag) finishPointerDrag(true);
	};
	const cancel = () => { cancelPointerDrag(); };
	body.addEventListener("pointermove", move);
	body.addEventListener("pointerup", up);
	body.addEventListener("pointercancel", cancel);
	body.addEventListener("windowblur", cancel);
	return () => {
		cancel();
		body.removeEventListener("pointermove", move);
		body.removeEventListener("pointerup", up);
		body.removeEventListener("pointercancel", cancel);
		body.removeEventListener("windowblur", cancel);
	};
}

interface DropContext {
	source: Element;
	pointer: PointerEvent;
	final: boolean;
}

interface Drop {
	action: DragAction;
	run: () => void;
}

interface DropTarget {
	match: (data: DragData, context: DropContext) => Drop | false | undefined;
	feedback?: (state: DropFeedback) => void;
}

const targets = new WeakMap<Element, Set<DropTarget>>();
let hovered: DropTarget | undefined;

function clearFeedback() {
	const target = hovered;
	hovered = undefined;
	target?.feedback?.(undefined);
}

export function registerDropTarget<T>(node: Element, format: DragFormat<T>, options: {
	resolve: (value: T, context: DropContext) => Drop | undefined;
	feedback?: (state: DropFeedback) => void;
}) {
	const target: DropTarget = {
		match(data, context) {
			const value = data.get(format);
			return value === undefined ? undefined : options.resolve(value, context) ?? false;
		},
		feedback: options.feedback,
	};
	const registered = targets.get(node) ?? new Set<DropTarget>();
	registered.add(target);
	targets.set(node, registered);
	return () => {
		if (hovered === target) clearFeedback();
		registered.delete(target);
		if (!registered.size) targets.delete(node);
	};
}

function findDrop(meta: DragMeta, context: DropContext) {
	const { clientX, clientY } = context.pointer;
	let rejected: DropTarget | undefined;
	let accepted: { target: DropTarget; drop: Drop } | undefined;
	for (let node = globalThis.__nb3dUI.document.elementFromPoint(clientX, clientY); node; node = node.parentNode) {
		for (const target of targets.get(node) ?? []) {
			const drop = target.match(meta.data, context);
			if (drop === undefined) continue;
			if (drop && meta.actions.includes(drop.action)) {
				accepted = { target, drop };
				break;
			}
			rejected ??= target;
		}
		if (accepted) break;
	}
	const next = accepted?.target ?? rejected;
	if (next !== hovered) {
		clearFeedback();
		hovered = next;
	}
	next?.feedback?.(accepted ? "accepted" : "rejected");
	return accepted?.drop;
}

const [preview, setPreview] = createSignal<{ meta: DragMeta; x: number; y: number; accepted: boolean }>();
export { preview as dragPreview };

export function startDrag(event: PointerEvent, source: Element, capture: Element, meta: DragMeta) {
	let drop: Drop | undefined;
	return startPointerDrag(event, capture, {
		move(pointer, final) {
			drop = findDrop(meta, { source, pointer, final });
			if (final) return;
			const body = globalThis.__nb3dUI.document.body.getBoundingClientRect();
			setPreview({
				meta, accepted: Boolean(drop),
				x: pointer.clientX - body.left - (meta.hotspot?.x ?? 0),
				y: pointer.clientY - body.top - (meta.hotspot?.y ?? 0),
			});
		},
		finish(committed) {
			clearFeedback();
			setPreview(undefined);
			if (committed) drop?.run();
		},
	});
}
