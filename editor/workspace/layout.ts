import { mountDockLayout, type DockNode } from "../ui/docking";

export function mountEditorDock() {
	const group = (id: string): DockNode => ({ kind: "group", key: id, tabs: [id], active: id });
	return mountDockLayout({
		kind: "split", key: "editor-left", axis: "x", ratio: 0.22,
		first: {
			kind: "split", key: "editor-left-column", axis: "y", ratio: 0.58,
			first: group("editor-hierarchy"),
			second: group("editor-files"),
		},
		second: {
			kind: "split", key: "editor-right", axis: "x", ratio: 0.72,
			first: {
				kind: "split", key: "editor-bottom", axis: "y", ratio: 0.72,
				first: group("editor-scene"),
				second: group("editor-console"),
			},
			second: {
				kind: "split", key: "editor-inspector-column", axis: "y", ratio: 0.72,
				first: group("editor-inspector"),
				second: group("editor-asset-details"),
			},
		},
	});
}
