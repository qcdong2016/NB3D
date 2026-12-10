import { createEffect, createMemo, createSignal, on, onCleanup, Show } from "solid-js";
import { clearTimeout, setTimeout } from "node:timers";
import { render } from "./renderer";
import {
	editor, EditorView, editorStyles, hasPrefabs, hasProject, openFolderDialog, openImportDialog,
	openPrefabDialog, openSceneDialog, canInstantiatePrefab, instantiatePrefabDialog,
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
import { assets, project, refreshAssets, setAssetError, setFlashingAssets, updateProject } from "./project";
import { errorMessage } from "./assets/database";
import { parentPath } from "./assets/files";
import { watchAssets } from "./assets/watch";
import baseStyles from "./ui/base.uss?raw";

export { handleEditorEscape as dismissActiveOverlay } from "./index";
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
	const menus = createMenus({
		newPrefab: () => editor.newDocument("prefab"),
		newScene: () => editor.newDocument("scene"),
		saveDocument: () => editor.save(),
		canInstantiatePrefab, instantiatePrefab: instantiatePrefabDialog,
		hasPrefabs, hasProject, openFolderDialog, openImportDialog, openPrefabDialog,
		openSceneDialog, refreshAssets: requestRefresh, returnToProjects: () => editor.returnToProjects(),
	});
	const [editing, setEditing] = createSignal(Boolean(projectPath));
	const dispose = render(() => {
		const enter = () => watcher?.enter();
		const leave = () => watcher?.leave();
		document.body.addEventListener("windowfocus", enter);
		document.body.addEventListener("windowblur", leave);
		onCleanup(() => {
			document.body.removeEventListener("windowfocus", enter);
			document.body.removeEventListener("windowblur", leave);
		});
		const projectRoot = createMemo(() => project()?.root);
		createEffect(on(projectRoot, root => {
			if (!root) return;
			watcher = watchAssets(root, requestRefresh, error => setAssetError("无法监控资源目录 · " + errorMessage(error)),
				projects.metadataChanged);
			onCleanup(() => {
				watcher?.close();
				watcher = undefined;
				clearFlash();
				setRefreshPhase("idle");
			});
		}));
		return <div class="screen">
			<Show when={editing()} fallback={<Dashboard enter={() => setEditing(true)} />}>
				<EditorView leave={() => setEditing(false)} menus={menus} refreshAssets={requestRefresh} />
			</Show>
			<WindowLayer /><OverlayHost />
			<Show when={inputBlocked()}>
				<div class="asset-refresh-overlay" role="status"><span>正在刷新资源库…</span></div>
			</Show>
		</div>;
	}, document.body);
	return { dispose, inputBlocked, afterBlockedFrame };
}
