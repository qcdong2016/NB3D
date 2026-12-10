import { createSignal } from "solid-js";
import { ResourceTree, type ResourceTreeEntry } from "../assets/resource-tree";
import { MenuOverlay } from "../menu";

export function OpenSceneDialog(props: { openScene: (path: string) => void; close: () => void }) {
	const [file, setFile] = createSignal<ResourceTreeEntry>();
	return (
		<MenuOverlay dismiss={props.close} modal initialFocus="editor-open-scene-cancel">
			<div class="scene-dialog-frame">
				<div id="editor-open-scene-dialog" class="scene-dialog" role="dialog" aria-label="打开场景" aria-modal="true">
					<div class="scene-dialog-title">打开场景</div>
					<ResourceTree scenesOnly selected={file()?.path} select={setFile} />
					<div class="row scene-dialog-actions">
						<span class="scene-dialog-path">{file()?.path ?? "选择场景文件"}</span>
						<button id="editor-open-scene-confirm" class="primary-action" disabled={!file()} onClick={() => {
							const entry = file();
							if (!entry) return;
							props.openScene(entry.path);
						}}>打开</button>
						<button id="editor-open-scene-cancel" onClick={props.close}>取消</button>
					</div>
				</div>
			</div>
		</MenuOverlay>
	);
}
