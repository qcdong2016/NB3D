import { onCleanup, type JSX } from "solid-js";
import { MenuOverlay } from "../menu";
import type { Element, KeyEvent } from "../runtime/nb3d-ui";

const edge = 8;
const gap = 4;

export function Popover(props: {
	anchor: Element;
	dismiss: () => void;
	initialFocus?: () => Element | undefined;
	matchAnchorWidth?: boolean;
	preferSide?: boolean;
	class?: string;
	role: "dialog" | "listbox" | "menu";
	label: string;
	onKeyDown?: (event: KeyEvent, close: () => void) => void;
	children: (close: () => void) => JSX.Element;
}) {
	let panel!: Element;
	const document = globalThis.__nb3dUI.document;

	function close() {
		const anchor = props.anchor;
		props.dismiss();
		for (let node: Element | null = anchor; node; node = node.parentNode) {
			if (node !== document.body) continue;
			anchor.focus();
			break;
		}
	}

	function open() {
		const host = panel.parentNode;
		if (!host) return;
		const anchor = props.anchor;
		const position = () => {
			const area = host.getBoundingClientRect();
			const target = anchor.getBoundingClientRect();
			const width = Math.max(0, area.width - edge * 2);
			const height = Math.max(0, area.height - edge * 2);
			panel.style.setProperty("max-width", width + "px");
			panel.style.setProperty("max-height", height + "px");
			if (props.matchAnchorWidth) panel.style.setProperty("width", Math.min(width, Math.max(120, target.width)) + "px");

			const size = panel.getBoundingClientRect();
			const side = target.right - area.left + gap;
			if (props.preferSide && (target.left - area.left > size.width + edge + gap || side + size.width <= area.width - edge)) {
				const left = target.left - area.left - gap - size.width;
				panel.style.setProperty("left", (left >= edge ? left : side) + "px");
				panel.style.setProperty("top", Math.max(edge, Math.min(target.top - area.top, area.height - edge - size.height)) + "px");
				return;
			}
			const above = Math.max(0, target.top - area.top - edge - gap);
			const below = Math.max(0, area.bottom - target.bottom - edge - gap);
			const placeAbove = below < size.height && above > below;
			const space = placeAbove ? above : below;
			panel.style.setProperty("max-height", Math.min(height, space) + "px");
			const top = placeAbove ? target.top - area.top - gap - Math.min(size.height, space) : target.bottom - area.top + gap;
			const left = target.left - area.left;
			panel.style.setProperty("top", Math.max(edge, Math.min(top, area.height - edge - Math.min(size.height, space))) + "px");
			panel.style.setProperty("left", Math.max(edge, Math.min(left, area.width - edge - size.width)) + "px");
		};

		position();
		props.initialFocus?.()?.focus();
		document.body.addEventListener("resize", position);
		onCleanup(() => document.body.removeEventListener("resize", position));
		for (let parent = anchor.parentNode; parent; parent = parent.parentNode) {
			const container = parent;
			container.addEventListener("scroll", position);
			onCleanup(() => container.removeEventListener("scroll", position));
		}
	}

	return <MenuOverlay dismiss={close} onOpen={open}>
		<div class={"editor-popover" + (props.class ? " " + props.class : "")} role={props.role} aria-label={props.label}
			ref={(element: Element) => { panel = element; }} onKeyDown={(event: KeyEvent) => {
				if (event.key === "Escape") {
					event.preventDefault();
					close();
				} else props.onKeyDown?.(event, close);
			}}>
			{props.children(close)}
		</div>
	</MenuOverlay>;
}
