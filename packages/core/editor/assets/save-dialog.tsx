import { t } from "../i18n";
import { text } from "../text";
import { createMemo, createSignal, For, Show } from "solid-js";
import { MenuOverlay } from "../menu";
import { assets, selectedAsset } from "../project/state";
import { isDocumentPath } from "../scene/scene-document";
import { assetDirectories } from "./database";
import { parentPath } from "./files";
import { ResourceTree, type ResourceTreeEntry } from "./resource-tree";

export function SaveDocumentDialog(props: {
	title: string;
	initialName: string;
	initialFolder?: string;
	suffix: string;
	error: string;
	save: (path: string) => void;
	close: () => void;
}) {
	const root = assetDirectories[0];
	const entry = assets().find(asset => asset.path === selectedAsset() && asset.path.startsWith(root + "/"));
	const [folder, setFolder] = createSignal(props.initialFolder ?? (entry ? (entry.directory ? entry.path : parentPath(entry.path)) : root));
	const [selected, setSelected] = createSignal(folder());
	const [expandRequest, expand] = createSignal({ key: folder(), suffix: props.suffix });
	const [name, setName] = createSignal(props.initialName);
	const [validationError, setValidationError] = createSignal("");
	const breadcrumb = createMemo(() => {
		const parts = folder().split("/");
		return parts.map((name, index) => ({ name, path: parts.slice(0, index + 1).join("/") }));
	});

	function chooseFolder(path: string) {
		setFolder(path);
		setSelected(path);
		expand({ key: path, suffix: props.suffix });
	}

	function select(entry: ResourceTreeEntry) {
		setSelected(entry.path);
		setFolder(entry.directory ? entry.path : parentPath(entry.path));
		if (!entry.directory) setName(entry.name);
		setValidationError("");
	}

	function submit() {
		const entered = name().trim();
		if (!entered || entered.startsWith(".") || /[\\/:\x00-\x1f]/.test(entered)) {
			setValidationError(t(text.enterAValidFilename));
			return;
		}
		const suffix = props.suffix;
		if (isDocumentPath(suffix) && isDocumentPath(entered) && !entered.toLowerCase().endsWith(suffix)) {
			setValidationError(t(text.expectedFileExtension) + " " + suffix);
			return;
		}
		setValidationError("");
		props.save(folder() + "/" + (entered.toLowerCase().endsWith(suffix) ? entered : entered + suffix));
	}

	return (
		<MenuOverlay dismiss={props.close} modal initialFocus="editor-document-name">
			<div class="scene-dialog-frame">
				<div id="editor-save-document-dialog" class="scene-dialog save-document-dialog" role="dialog" aria-modal="true" aria-label={props.title}>
					<div class="scene-dialog-title">{props.title}</div>
					<div class="row save-document-location" aria-label={t(text.saveLocation)}>
						<For each={breadcrumb()}>{(part, index) => (
							<>
								<Show when={index() > 0}><span aria-hidden="true">/</span></Show>
								<button onClick={() => chooseFolder(part.path)}>{part.name}</button>
							</>
						)}</For>
					</div>
					<ResourceTree selected={selected()} saveLocation={expandRequest()} select={select}
						open={entry => { if (entry.directory) chooseFolder(entry.path); }} />
					<div class="row save-document-name">
						<span>{t(text.filename)}</span>
						<input id="editor-document-name" class="editor-detail-input" aria-label={t(text.filename)}
							value={name()} onInput={event => { setName(event.currentTarget.value); setValidationError(""); }}
							onChange={submit} />
					</div>
					<Show when={validationError() || props.error}>
						<span class="editor-error save-document-error" role="alert">{validationError() || props.error}</span>
					</Show>
					<div class="row scene-dialog-actions">
						<button onClick={props.close}>{t(text.cancel)}</button>
						<button id="editor-document-save" class="primary-action" disabled={!name().trim()} onClick={submit}>{t(text.save)}</button>
					</div>
				</div>
			</div>
		</MenuOverlay>
	);
}
