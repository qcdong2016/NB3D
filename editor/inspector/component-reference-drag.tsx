import { onCleanup } from "solid-js";
import { t } from "../i18n";
import type { Element, PointerEvent } from "../runtime/vibe-ui";
import type { ScriptReference } from "../scripts/references";
import { scriptReferenceFormat } from "../scripts/reference-drag";
import { cancelPointerDrag, DragData, startDrag } from "../ui/drag";

export function ComponentReferenceDrag(props: { reference: () => ScriptReference | undefined; label: string }) {
	let handle!: Element;
	onCleanup(() => cancelPointerDrag(handle));

	return <button class="component-reference-drag" title={t("dragComponentReference")}
		aria-label={t("dragComponentReference")} ref={(element: Element) => { handle = element; }}
		onPointerDown={(event: PointerEvent) => {
			const reference = props.reference();
			if (!reference) return;
			startDrag(event, handle, handle, {
				data: new DragData().set(scriptReferenceFormat, reference), actions: ["link"], label: props.label,
			});
		}}>{"\uF58E"}</button>;
}

export function nativeComponentReference(node: Node, index: number): ScriptReference | undefined {
	const component = node.componentType(index);
	if (!component) return;
	let occurrence = 0;
	for (let sibling = 0; sibling < index; sibling++)
		if (node.componentType(sibling) === component) occurrence++;
	return { node, component, occurrence };
}
