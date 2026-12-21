import { createMemo, onCleanup, onMount, Show } from "solid-js";
import type { Element } from "../runtime/nb3d-ui";
import { dragPreview, mountDragInput } from "./drag";

export function DragLayer() {
	const meta = createMemo(() => dragPreview()?.meta);
	const layer = <div class="editor-drag-layer" aria-hidden="true">
		<Show when={meta()} keyed>{item => (
			<div id="editor-drag-preview" class={dragPreview()?.accepted ? "editor-drag-preview" :
				"editor-drag-preview editor-drag-invalid"}
				style={{ left: (dragPreview()?.x ?? 0) + "px", top: (dragPreview()?.y ?? 0) + "px" }}>
				{item.icon?.()}
				<span class="editor-drag-label">{item.label}</span>
			</div>
		)}</Show>
	</div> as unknown as Element;
	onMount(() => {
		const body = globalThis.__nb3dUI.document.body;
		const removeInput = mountDragInput(body);
		body.appendChild(layer);
		onCleanup(() => {
			removeInput();
			body.removeChild(layer);
		});
	});
	return null;
}
