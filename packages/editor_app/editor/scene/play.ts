import { batch, createSignal } from "solid-js";
import type { AssetReference } from "../assets/reference";
import { t } from "../i18n";
import { projects } from "../project/store";
import { prepareScripts } from "../scripts/runtime";
import { PlaySession } from "../scripts/play-session";
import { text } from "../text";
import { activateDockTab, dockLayout, focusDockContent, maximizeWindow, maximizedWindow } from "../ui/docking";
import { cancelPointerDrag } from "../ui/drag";
import { logEditor, setConsoleOpen } from "../workspace/console-log";
import { dirty, editDocument, editor, findCamera } from "./editor-scene";

export const [maximizeOnPlay, setMaximizeOnPlay] = createSignal(false);
let beforePlay: { maximized?: string; tab?: string } | undefined;
const [activeSession, setSession] = createSignal<PlaySession>();

export function playback() {
	const session = activeSession();
	const state = session?.state;
	if (session && state) return { session, state };
}

function errorDetails(error: unknown) {
	return error instanceof Error ? error.stack ?? error.message : String(error);
}

export function reportPlayError(error: unknown, source = t(text.play)) {
	const message = error instanceof Error && error.cause !== undefined
		? error.message + " · " + errorDetails(error.cause) : errorDetails(error);
	logEditor("error", source, message);
	setConsoleOpen(true);
	activateDockTab("editor-console");
}

export async function startPlay(reference: AssetReference, previous?: PlaySession) {
	const project = projects.info();
	if (!project || playback()?.session !== previous) return;
	cancelPointerDrag();
	let session: PlaySession | undefined;
	try {
		const current = editDocument();
		const edited = current.kind === "scene" && dirty() ? current : undefined;
		const { root, path, resources, issues } = projects.playScene(reference, edited);
		if (issues.length) throw new Error(issues.map(issue => issue.message).join("\n"));
		const view = findCamera(root);
		if (!view) throw new Error(t(text.gameCameraMissing) + " " + path);
		session = new PlaySession(root, view.camera, {
			open: startPlay,
			report: reportPlayError,
			fail(error, current) {
				if (activeSession() === current) stopPlay();
				reportPlayError(error);
			},
		});
		session.viewport.setRenderSettings(resources.environment?.settings);
		const game = session;
		batch(() => {
			setSession(game);
			editor.showRuntime(game.viewport, { kind: "scene", root, path, resources });
			if (!previous) {
				const maximized = maximizedWindow();
				maximizeWindow(undefined);
				const tab = dockLayout().panes.find(pane => pane.tabs.includes("editor-game"))?.active;
				beforePlay = { maximized, tab: maximizeOnPlay() || maximized ? tab : undefined };
				activateDockTab("editor-game");
				if (maximizeOnPlay() || maximized === "editor-game") maximizeWindow("editor-game");
			}
		});
		if (!previous) focusDockContent("editor-game");
		previous?.game.stop(true);
		const instantiate = await prepareScripts(project.root, root, view.camera, resources);
		// Stop or window close can cancel an in-flight build before any project code executes.
		if (activeSession() !== session) return;
		game.start(instantiate(game));
	} catch (error) {
		if (session && activeSession() !== session) return;
		stopPlay();
		reportPlayError(error);
	}
}

export function togglePause() {
	const current = playback();
	if (!current || current.state === "starting") return;
	const { session, state } = current;
	if (state === "playing") session.game.pause();
	else {
		session.game.resume();
		focusDockContent("editor-game");
	}
}

export function stopPlay() {
	const current = activeSession();
	if (!current) return false;
	cancelPointerDrag();
	batch(() => {
		editor.restoreDocument();
		setSession(undefined);
		activateDockTab(beforePlay?.tab ?? "editor-scene");
		maximizeWindow(beforePlay?.maximized);
	});
	focusDockContent(maximizedWindow() ?? beforePlay?.tab ?? "editor-scene");
	beforePlay = undefined;
	current.game.stop();
	return true;
}
