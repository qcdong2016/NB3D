import { t } from "../i18n";
import { text } from "../text";
import { createSignal } from "solid-js";
import { ResourceTree, type ResourceTreeEntry } from "../assets/resource-tree";
import { MenuOverlay } from "../menu";

export function OpenSceneDialog(props: { openScene: (path: string) => void; close: () => void }) {
	const [file, setFile] = createSignal<ResourceTreeEntry>();
	return (
		<MenuOverlay dismiss={props.close} modal initialFocus="editor-open-scene-cancel">
			<div class="scene-dialog-frame">
				<div id="editor-open-scene-dialog" class="scene-dialog" role="dialog" aria-label={t(text.openScene)} aria-modal="true">
					<div class="scene-dialog-title">{t(text.openScene)}</div>
					<ResourceTree scenesOnly selected={file()?.path} select={setFile} />
					<div class="row scene-dialog-actions">
						<span class="scene-dialog-path">{file()?.path ?? t(text.selectASceneFile)}</span>
						<button id="editor-open-scene-confirm" class="primary-action" disabled={!file()} onClick={() => {
							const entry = file();
							if (!entry) return;
							props.openScene(entry.path);
						}}>{t(text.open)}</button>
						<button id="editor-open-scene-cancel" onClick={props.close}>{t(text.cancel)}</button>
					</div>
				</div>
			</div>
		</MenuOverlay>
	);
}
