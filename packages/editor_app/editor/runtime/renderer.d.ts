import type { JSX } from "solid-js";
import type { Element } from "./nb3d-ui";

export function render(component: () => JSX.Element, parent: Element): () => void;
