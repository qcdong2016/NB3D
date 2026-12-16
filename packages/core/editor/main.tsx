import { t } from "./i18n";
import { text } from "./text";
import { createEffect, createMemo, createSignal, ErrorBoundary, For, on, onCleanup, Show } from "solid-js";
import { clearInterval, clearTimeout, setInterval, setTimeout } from "node:timers";
import { render } from "./runtime/renderer";
import { canInstantiatePrefab, editor, handleEditorEscape, hasPrefabs } from "./scene/editor-scene";
import { playback, stopPlay, updatePlay } from "./scene/play";
import { instantiatePrefabDialog, openFolderDialog, openImportDialog, openPrefabDialog, openSceneDialog, openStartupSceneDialog } from "./workspace/dialogs";
import type { Element } from "./runtime/vibe-ui";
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

export { exitRequested } from "./scene/editor-scene";
export const dismissActiveOverlay = () => stopPlay() || handleEditorEscape();
export { canCloseEditor } from "./workspace/dialogs";
export const prepareScene = (width: number, height: number) => editor.prepare(width, height);

export function mountEditor(projectPath: string, assetsDirectory: string, createMenus: typeof createEditorMenus,
	enginePath: string) {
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
	const [settingsOpen, setSettingsOpen] = createSignal(false);
	const openSettings = () => setSettingsOpen(true);
	const menus = createMenus({
		newPrefab: () => editor.newDocument("prefab"),
		newScene: () => editor.newDocument("scene"),
		saveDocument: () => editor.save(),
		canInstantiatePrefab, instantiatePrefab: instantiatePrefabDialog,
		hasPrefabs, hasProject, openFolderDialog, openImportDialog, openPrefabDialog,
		openSceneDialog, openStartupSceneDialog, refreshAssets: requestRefresh, returnToProjects: () => editor.returnToProjects(),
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
				<WindowLayer hidden={Boolean(playback())} />
				<Show when={editing() && consoleOpen()}><ConsoleWindow /></Show>
				<Show when={playback()?.session} keyed>{session => {
					let view!: Element;
					onCleanup(() => view.setViewport());
					return <div id="editor-game" ref={(node: Element) => {
						view = node;
						view.setViewport(session.viewport);
					}}>
						<ErrorBoundary fallback={error => { session.failUI(error); return null; }}>
							<For each={session.views()}>{({ script, context }) => script.render!(context)}</For>
						</ErrorBoundary>
						<Show when={playback()?.state === "starting"}>
							<div class="asset-refresh-overlay" role="status"><span>{t(text.startingGame)}</span></div>
						</Show>
					</div>;
				}}</Show>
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
