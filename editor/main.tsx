import { render } from "./renderer";
import { editor, EditorView, editorStyles } from "./index";
import { OverlayHost } from "./ui/menu";
import { WindowLayer } from "./ui/floating-window";
import { loadUiFonts } from "./ui/fonts";
import { editorAsset, setEditorAssets } from "./paths";
import { projects } from "./project-store";
import { updateProject } from "./project";
import baseStyles from "./ui/base.uss?raw";

export { dismissActiveOverlay } from "./ui/menu";
export const prepareScene = (width: number, height: number) => editor.prepare(width, height);

export function mountEditor(projectPath: string, assetsDirectory: string) {
	const { document, setStyleSheet } = globalThis.__vibeUI;
	setEditorAssets(assetsDirectory);
	projects.initialize(projectPath);
	updateProject();
	loadUiFonts(editorAsset("fonts/fa-solid-900.ttf"));
	setStyleSheet(baseStyles + "\n" + editorStyles);
	editor.start();
	return render(() => <div class="screen"><EditorView /><WindowLayer /><OverlayHost /></div>, document.body);
}
