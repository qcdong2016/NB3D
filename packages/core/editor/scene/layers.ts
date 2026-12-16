import { createMemo, createSignal } from "solid-js";
import { t } from "../i18n";
import { project } from "../project/state";
import { projects } from "../project/store";
import { text } from "../text";

export const editorLayer = 31;
export const gameLayers = Array.from({ length: editorLayer }, (_, index) => index);
export const sceneLayers = [...gameLayers, editorLayer];
export const gameMask = ~(1 << editorLayer);

const builtIn: Record<number, string> = { 0: "Default", 1: "TransparentFX", 2: "Ignore Raycast", 4: "Water", 5: "UI" };
export const userLayers = gameLayers.filter(index => !builtIn[index]);
const [namesChanged, refresh] = createSignal<void>(undefined, { equals: false });
export const layerNames = createMemo(() => {
	namesChanged();
	return project() ? projects.layerNames() : {};
});

export function layerName(index: number) {
	if (index === editorLayer) return t(text.editorLayer);
	return builtIn[index] || layerNames()[index] || t(text.unnamedLayer, { index });
}

export function saveLayerNames(names: Record<string, string>) {
	const layers: Record<string, string> = {};
	const used = new Set(Object.values(builtIn));
	for (const index of userLayers) {
		const name = names[index]?.trim();
		if (!name) continue;
		if (used.has(name)) throw new Error(t(text.duplicateLayer));
		used.add(name);
		layers[index] = name;
	}
	projects.setLayerNames(layers);
	refresh();
}
