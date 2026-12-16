import { t } from "../i18n";
import { text } from "../text";
import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { MenuBar, type MenuGroup } from "../menu";

export function TitleBar(props: { menus?: readonly MenuGroup[]; projectName?: string }) {
	const [maximized, setMaximized] = createSignal(app.windowMaximized());
	onMount(() => {
		const { body } = globalThis.__vibeUI.document;
		const update = () => setMaximized(app.windowMaximized());
		app.setWindowDragRegion("editor-window-drag");
		body.addEventListener("windowstatechange", update);
		onCleanup(() => body.removeEventListener("windowstatechange", update));
	});
	return <div id="editor-title-bar" class="editor-title-bar">
		<Show when={props.menus}>{menus => <MenuBar menus={menus()} />}</Show>
		<div id="editor-window-drag" class="editor-window-drag">
			<span class="editor-window-title">{props.projectName ? `${props.projectName} · Vibe Editor` : "Vibe Editor"}</span>
		</div>
		<div class="editor-window-controls">
			<button id="editor-window-minimize" class="editor-window-control" aria-label={t(text.minimize)} title={t(text.minimize)}
				onClick={() => app.minimizeWindow()}>{"\uF2D1"}</button>
			<button id="editor-window-maximize" class="editor-window-control" aria-label={maximized() ? t(text.restore) : t(text.maximize)}
				title={maximized() ? t(text.restore) : t(text.maximize)} onClick={() => {
					if (app.toggleWindowMaximized()) setMaximized(app.windowMaximized());
				}}>{maximized() ? "\uF2D2" : "\uF2D0"}</button>
			<button id="editor-window-close" class="editor-window-control editor-window-exit" aria-label={t(text.closeWindow)} title={t(text.closeWindow)}
				onClick={() => app.requestWindowClose()}>{"\uF00D"}</button>
		</div>
	</div>;
}
