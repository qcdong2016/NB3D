import { createEffect, createMemo, ErrorBoundary, For, onCleanup, onMount, Show } from "solid-js";
import { t } from "../i18n";
import type { Element } from "../runtime/nb3d-ui";
import { text } from "../text";
import { editDocument, editor, findCamera, hierarchy } from "./editor-scene";
import { registerDockFocus } from "../ui/docking";
import { playback } from "./play";

export function GameViewport() {
	let view!: Element;
	// This view stays on the edit scene while the main viewport follows play sessions.
	const preview = editor.editView;
	const session = createMemo(() => playback()?.session);
	const camera = createMemo(() => {
		if (session()) return;
		hierarchy().structure.track();
		return findCamera(editDocument().root)?.camera;
	});
	createEffect(() => {
		const game = session();
		const lens = camera();
		preview.setCamera(lens);
		view.setViewport(game?.viewport ?? (lens && preview));
	});
	onMount(() => onCleanup(registerDockFocus("editor-game", () => view.focus())));
	onCleanup(() => view.setViewport());

	return <div id="editor-game-viewport" ref={(node: Element) => { view = node; }}>
		<Show when={session()} keyed fallback={
			<Show when={!camera()}><div class="game-placeholder"><span class="editor-hint">{t(text.noSceneCamera)}</span></div></Show>
		}>{game => <>
			<ErrorBoundary fallback={error => { game.failUI(error); return null; }}>
				<For each={game.views()}>{({ script, context }) => script.render!(context)}</For>
			</ErrorBoundary>
			<Show when={playback()?.state === "starting"}>
				<div class="asset-refresh-overlay" role="status"><span>{t(text.startingGame)}</span></div>
			</Show>
		</>}</Show>
	</div>;
}
