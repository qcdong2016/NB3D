import { t } from "./i18n";
import { createEffect, createMemo, createSignal, on, onCleanup, Show } from "solid-js";
import { clearInterval, clearTimeout, setInterval, setTimeout } from "node:timers";
import { render } from "./runtime/renderer";
import { canInstantiatePrefab, editor, hasPrefabs } from "./scene/editor-scene";
import { instantiatePrefabDialog, openFolderDialog, openImportDialog, openPrefabDialog, openSceneDialog } from "./workspace/dialogs";
import { EditorView } from "./workspace/view";
import { TitleBar } from "./workspace/title-bar";
import { EditorSettings } from "./workspace/settings";
import { ConsoleWindow } from "./workspace/console";
import { consoleOpen, drainEngineLog, setConsoleOpen } from "./workspace/console-log";
import { Dashboard } from "./project/dashboard";
import { OverlayHost } from "./menu";
import type { createEditorMenus } from "./menu/commands";
import { DragLayer } from "./ui/drag-layer";
import { WindowLayer } from "./ui/floating-window";
import { loadUiFonts } from "./ui/fonts";
import { configureSlang } from "../../import_slang/editor/slang";
import type { SlangCompiler } from "../../import_slang/editor/slang-compiler";
import { editorAsset, setEditorAssets } from "./runtime/paths";
import { projects } from "./project/store";
import { assets, hasProject, project, refreshAssets, setAssetError, setFlashingAssets, updateProject } from "./project/state";
import { errorMessage } from "./assets/database";
import { parentPath } from "./assets/files";
import { watchAssets } from "./assets/watch";
import baseStyles from "./ui/base.uss?raw";
import editorStyles from "./workspace/styles.uss?raw";

export { exitRequested, handleEditorEscape as dismissActiveOverlay } from "./scene/editor-scene";
export { canCloseEditor } from "./workspace/dialogs";
export const prepareScene = (width: number, height: number) => editor.prepare(width, height);

export function mountEditor(projectPath: string, assetsDirectory: string, createMenus: typeof createEditorMenus,
	slang: SlangCompiler | undefined, enginePath: string) {
	configureSlang(slang);
	const { document, setStyleSheet } = globalThis.__vibeUI;
	setEditorAssets(assetsDirectory, enginePath);
	projects.initialize(projectPath);
	updateProject();
	loadUiFonts(editorAsset("fonts/fa-solid-900.ttf"));
	setStyleSheet(baseStyles + "\n" + editorStyles);
	editor.start();
	const [refreshPhase, setRefreshPhase] = createSignal<"idle" | "pending" | "draining">("idle");
	const inputBlocked = () => refreshPhase() !== "idle";
	let watcher: ReturnType<typeof watchAssets> | undefined;
	let flashTimer: ReturnType<typeof setTimeout> | undefined;
	function clearFlash() {
		if (flashTimer !== undefined) clearTimeout(flashTimer);
		flashTimer = undefined;
		setFlashingAssets(new Set<string>());
	}
	function runRefresh(paths?: readonly string[]) {
		try {
			if (!refreshAssets(paths)) return;
			if (paths) {
				clearFlash();
				const entries = assets();
				setFlashingAssets(new Set(paths.map(path =>
					entries.some(entry => entry.path === path) ? path : parentPath(path))));
				flashTimer = setTimeout(clearFlash, 650);
			}
			editor.refreshReferences();
		} catch (error) {
			setAssetError(errorMessage(error));
		}
	}
	function requestRefresh(paths?: readonly string[]) {
		if (!project() || refreshPhase() === "pending") return;
		if (paths && projects.canRefreshFiles(paths)) runRefresh(paths);
		else {
			clearFlash();
			setRefreshPhase("pending");
		}
	}
	function afterBlockedFrame() {
		if (refreshPhase() === "draining") {
			setRefreshPhase("idle");
		} else if (refreshPhase() === "pending") {
			watcher?.cancelPending();
			setRefreshPhase("draining");
			runRefresh();
		}
	}
	const [editing, setEditing] = createSignal(Boolean(projectPath));
	const [settingsOpen, setSettingsOpen] = createSignal(false);
	const openSettings = () => setSettingsOpen(true);
	const menus = createMenus({
		newPrefab: () => editor.newDocument("prefab"),
		newScene: () => editor.newDocument("scene"),
		saveDocument: () => editor.save(),
		canInstantiatePrefab, instantiatePrefab: instantiatePrefabDialog,
		hasPrefabs, hasProject, openFolderDialog, openImportDialog, openPrefabDialog,
		openSceneDialog, refreshAssets: requestRefresh, returnToProjects: () => editor.returnToProjects(),
		openConsole: () => setConsoleOpen(true), openSettings,
	});
	const dispose = render(() => {
		drainEngineLog();
		const flushLogs = setInterval(drainEngineLog, 100);
		const enter = () => watcher?.enter();
		const leave = () => watcher?.leave();
		document.body.addEventListener("windowfocus", enter);
		document.body.addEventListener("windowblur", leave);
		onCleanup(() => {
			clearInterval(flushLogs);
			document.body.removeEventListener("windowfocus", enter);
			document.body.removeEventListener("windowblur", leave);
		});
		const projectRoot = createMemo(() => project()?.root);
		createEffect(on(projectRoot, root => {
			if (!root) return;
			watcher = watchAssets(root, requestRefresh, error => setAssetError(t("watchAssetsFailed") + " " + errorMessage(error)),
				projects.metadataChanged);
			onCleanup(() => {
				watcher?.close();
				watcher = undefined;
				clearFlash();
				setRefreshPhase("idle");
			});
		}));
		return <div class="screen">
			<TitleBar menus={editing() ? menus : undefined} projectName={editing() ? project()?.name : undefined} />
			<div class="editor-window-content">
				<Show when={editing()} fallback={<Dashboard enter={() => setEditing(true)} openSettings={openSettings} />}>
					<EditorView leave={() => setEditing(false)} refreshAssets={requestRefresh} />
				</Show>
				<WindowLayer />
				<Show when={editing() && consoleOpen()}><ConsoleWindow /></Show>
				<OverlayHost />
				<DragLayer />
				<EditorSettings open={settingsOpen()} close={() => setSettingsOpen(false)}
					restoreFocus={() => document.getElementById(editing() ? "editor-menu-window" : "dashboard-settings")?.focus()} />
				<Show when={inputBlocked()}>
					<div class="asset-refresh-overlay" role="status"><span>{t("refreshingAssetDatabase")}</span></div>
				</Show>
			</div>
		</div>;
	}, document.body);
	return { dispose, inputBlocked, afterBlockedFrame };
}
