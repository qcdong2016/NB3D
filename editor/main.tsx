import { createSignal, Show } from "solid-js";
import { render } from "./renderer";
import {
	editor, EditorView, editorStyles, hasDocument, hasPrefabs, hasProject, openFolderDialog, openImportDialog,
	openPrefabDialog, openSceneDialog, canSaveDocument, canInstantiatePrefab, instantiatePrefabDialog,
} from "./index";
import { Dashboard } from "./dashboard";
import { OverlayHost } from "./menu";
import type { createEditorMenus } from "./menu/commands";
import { WindowLayer } from "./ui/floating-window";
import { loadUiFonts } from "./ui/fonts";
import { configureSlang } from "./assets/slang";
import type { SlangCompiler } from "./assets/slang-compiler";
import { editorAsset, setEditorAssets } from "./paths";
import { projects } from "./project-store";
import { refreshAssets, updateProject } from "./project";
import baseStyles from "./ui/base.uss?raw";

export { dismissActiveOverlay } from "./menu";
export { canCloseEditor, exitRequested } from "./index";
export const prepareScene = (width: number, height: number) => editor.prepare(width, height);

export function mountEditor(projectPath: string, assetsDirectory: string, createMenus: typeof createEditorMenus,
	slang: SlangCompiler | undefined) {
	configureSlang(slang);
	const { document, setStyleSheet } = globalThis.__vibeUI;
	setEditorAssets(assetsDirectory);
	projects.initialize(projectPath);
	updateProject();
	loadUiFonts(editorAsset("fonts/fa-solid-900.ttf"));
	setStyleSheet(baseStyles + "\n" + editorStyles);
	editor.start();
	const menus = createMenus({
		newPrefab: () => editor.newDocument("prefab"),
		newScene: () => editor.newDocument("scene"),
		saveDocument: () => editor.save(),
		canSaveDocument, canInstantiatePrefab, instantiatePrefab: instantiatePrefabDialog,
		closeDocument: () => editor.closeDocument(),
		hasDocument, hasPrefabs, hasProject, openFolderDialog, openImportDialog, openPrefabDialog,
		openSceneDialog, refreshAssets: () => { if (refreshAssets()) editor.refreshReferences(); }, returnToProjects: () => editor.returnToProjects(),
	});
	const [editing, setEditing] = createSignal(Boolean(projectPath));
	return render(() => <div class="screen">
		<Show when={editing()} fallback={<Dashboard enter={() => setEditing(true)} />}>
			<EditorView leave={() => setEditing(false)} menus={menus} />
		</Show>
		<WindowLayer /><OverlayHost />
	</div>, document.body);
}
