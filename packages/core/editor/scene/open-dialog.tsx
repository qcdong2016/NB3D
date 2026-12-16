import { t } from "../i18n";
import { text } from "../text";
import { createSignal } from "solid-js";
import { ResourceTree } from "../assets/resource-tree";
import { MenuOverlay } from "../menu";

export function OpenSceneDialog(props: {
	openScene: (path: string) => void;
	close: () => void;
	initialPath?: string;
	title?: string;
	confirmLabel?: string;
}) {
	const [path, setPath] = createSignal(props.initialPath);
	const title = () => props.title ?? t(text.openScene);
	return (
		<MenuOverlay dismiss={props.close} modal initialFocus="editor-open-scene-cancel">
			<div class="scene-dialog-frame">
				<div id="editor-open-scene-dialog" class="scene-dialog" role="dialog" aria-label={title()} aria-modal="true">
					<div class="scene-dialog-title">{title()}</div>
					<ResourceTree scenesOnly selected={path()} select={entry => setPath(entry.path)}
						expandSelection={props.initialPath ? { key: props.initialPath } : undefined} />
					<div class="row scene-dialog-actions">
						<span class="scene-dialog-path">{path() ?? t(text.selectASceneFile)}</span>
						<button id="editor-open-scene-confirm" class="primary-action" disabled={!path()} onClick={() => {
							const selected = path();
							if (selected) props.openScene(selected);
						}}>{props.confirmLabel ?? t(text.open)}</button>
						<button id="editor-open-scene-cancel" onClick={props.close}>{t(text.cancel)}</button>
					</div>
				</div>
			</div>
		</MenuOverlay>
	);
}
