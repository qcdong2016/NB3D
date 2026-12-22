import { ProfilerWindow } from "./profiler/window";
import { BakeWindow } from "../../navigation/editor/bake";
import { t } from "./i18n";
import { text } from "./text";
import { createEffect, createMemo, createSignal, on, onCleanup, Show } from "solid-js";
import { clearInterval, clearTimeout, setInterval, setTimeout } from "node:timers";
import { render } from "./runtime/renderer";
import { canInstantiatePrefab, editor, handleEditorEscape, hasPrefabs, hierarchy, inspected } from "./scene/editor-scene";
import type { ObserveScene } from "./scene/hierarchy-model";
import { playback, stopPlay, updatePlay } from "./scene/play";
import { instantiatePrefabDialog, openFolderDialog, openImportDialog, openPrefabDialog, openSceneDialog, openStartupSceneDialog } from "./workspace/dialogs";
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
import { editorAsset, setEditorAssets } from "./runtime/paths";
import { projects } from "./project/store";
import { assets, hasProject, project, refreshAssets, setAssetError, setFlashingAssets, updateProject } from "./project/state";
import { errorMessage } from "./assets/database";
import { parentPath } from "./assets/files";
import { watchAssets } from "./assets/watch";
import baseStyles from "./ui/base.uss?raw";
import editorStyles from "./workspace/styles.uss?raw";
import particleStyles from "../../particles/editor/styles.uss?raw";

export { exitRequested } from "./scene/editor-scene";
export const dismissActiveOverlay = handleEditorEscape;
export { canCloseEditor } from "./workspace/dialogs";
export const prepareScene = (width: number, height: number) => editor.prepare(width, height);

export function mountEditor(projectPath: string, assetsDirectory: string, createMenus: typeof createEditorMenus,
	enginePath: string, observeScene: ObserveScene, showProfiler = false) {
	const { document, setStyleSheet } = globalThis.__nb3dUI;
	setEditorAssets(assetsDirectory, enginePath);
	projects.initialize(projectPath);
	updateProject();
	loadUiFonts(editorAsset("fonts/fa-solid-900.ttf"));
	setStyleSheet(baseStyles + "\n" + editorStyles + "\n" + particleStyles);
	editor.start();
	const [refreshPhase, setRefreshPhase] = createSignal<"idle" | "pending" | "draining">("idle");
	const inputBlocked = () => refreshPhase() !== "idle";
	let watcher: ReturnType<typeof watchAssets> | undefined;
	let refreshAfterPlay = false;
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
			editor.rebuildPrefabs();
			editor.refreshReferences();
		} catch (error) {
			setAssetError(errorMessage(error));
		}
	}
	function requestRefresh(paths?: readonly string[]) {
		if (!project() || refreshPhase() === "pending") return;
		if (playback()) {
			refreshAfterPlay = true;
			return;
		}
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
	const [profilerOpen, setProfilerOpen] = createSignal(showProfiler);
	const [bakeOpen, setBakeOpen] = createSignal(false);
	const [settingsOpen, setSettingsOpen] = createSignal(false);
	const openSettings = () => setSettingsOpen(true);
	const menus = createMenus({
		newPrefab: () => editor.newDocument("prefab"),
		newScene: () => editor.newDocument("scene"),
		saveDocument: () => editor.save(),
		canInstantiatePrefab, instantiatePrefab: instantiatePrefabDialog,
		hasPrefabs, hasProject, openFolderDialog, openImportDialog, openPrefabDialog,
		openSceneDialog, openStartupSceneDialog, refreshAssets: requestRefresh, returnToProjects: () => editor.returnToProjects(),
		openProfiler: () => setProfilerOpen(true),
		openBake: () => setBakeOpen(true),
		openConsole: () => setConsoleOpen(true), openSettings,
	});
	const dispose = render(() => {
		createEffect(on(hierarchy, model => {
			createEffect(() => model.observe(observeScene, inspected()));
			onCleanup(() => model.disconnect());
		}));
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
		createEffect(on(playback, current => {
			if (!current && refreshAfterPlay) {
				refreshAfterPlay = false;
				requestRefresh();
			}
		}));
		createEffect(on(projectRoot, root => {
			if (!root) return;
			const startup = projects.startupScene();
			if (startup) editor.openDocument(projects.assetPath(startup), "scene");
			watcher = watchAssets(root, requestRefresh, error => setAssetError(t(text.watchAssetsFailed) + " " + errorMessage(error)),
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
				<Show when={editing() && profilerOpen()}><ProfilerWindow autoStart={showProfiler} close={() => setProfilerOpen(false)} /></Show>
				<Show when={editing() && bakeOpen()}><BakeWindow close={() => setBakeOpen(false)} /></Show>
				<Show when={editing() && consoleOpen()}><ConsoleWindow /></Show>
				<OverlayHost />
				<DragLayer />
				<EditorSettings open={settingsOpen()} close={() => setSettingsOpen(false)}
					restoreFocus={() => document.getElementById(editing() ? "editor-menu-window" : "dashboard-settings")?.focus()} />
				<Show when={inputBlocked()}>
					<div class="asset-refresh-overlay" role="status"><span>{t(text.refreshingAssetDatabase)}</span></div>
				</Show>
			</div>
		</div>;
	}, document.body);
	return { dispose() { stopPlay(); dispose(); }, updatePlay, inputBlocked, afterBlockedFrame };
}
