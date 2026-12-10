import { createSignal } from "solid-js";
import type { TransformTool } from "./transform-gizmo";

export const [transformTool, setTransformTool] = createSignal<TransformTool>("move");
export const viewportInteraction: { highlightedHandle?: string; cancelDrag?: () => void } = {};
