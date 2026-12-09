import { createSignal, Show } from "solid-js";
import { render } from "./renderer";
import { editor, EditorView, editorStyles } from "./index";
import { Dashboard } from "./dashboard";
import { OverlayHost } from "./menu";
import "./menu/commands";
import { WindowLayer } from "./ui/floating-window";
import { loadUiFonts } from "./ui/fonts";
import { editorAsset, setEditorAssets } from "./paths";
import { projects } from "./project-store";
import { updateProject } from "./project";
import baseStyles from "./ui/base.uss?raw";

export { dismissActiveOverlay } from "./menu";
export const prepareScene = (width: number, height: number) => editor.prepare(width, height);

export function mountEditor(projectPath: string, assetsDirectory: string) {
	const { document, setStyleSheet } = globalThis.__vibeUI;
	setEditorAssets(assetsDirectory);
	projects.initialize(projectPath);
	updateProject();
	loadUiFonts(editorAsset("fonts/fa-solid-900.ttf"));
	setStyleSheet(baseStyles + "\n" + editorStyles);
	editor.start();
	const [editing, setEditing] = createSignal(Boolean(projectPath));
	return render(() => <div class="screen">
		<Show when={editing()} fallback={<Dashboard enter={() => setEditing(true)} />}>
			<EditorView leave={() => setEditing(false)} />
		</Show>
		<WindowLayer /><OverlayHost />
	</div>, document.body);
}
