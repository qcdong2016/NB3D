import type { JSX } from "solid-js";
import type { Element } from "./vibe-ui";

export function render(component: () => JSX.Element, parent: Element): () => void;
