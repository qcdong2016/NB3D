import { t } from "../i18n";
import { text } from "../text";
import { batch, createSignal, For, Show } from "solid-js";
import type { CreatableAssetKind } from "../assets/browser";
import { errorMessage } from "../assets/database";
import { basename } from "../assets/files";
import { materialSuffix } from "../../../core/editor/assets/materials";
import { SaveDocumentDialog } from "../assets/save-dialog";
import { hasActiveOverlay, MenuOverlay } from "../menu";
import { ProjectDialog } from "../project/dialog";
import { hasProject, selectAsset, updateProject } from "../project/state";
import { projects } from "../project/store";
import { canCloseEditor as canCloseScene, confirmChange, createDocument, document, documentError, editor, prefabFiles, saveRequest, select, setConfirmChange, setDocumentError, setSaveRequest } from "../scene/editor-scene";
import { OpenSceneDialog } from "../scene/open-dialog";
import { playback, reportPlayError, startPlay, stopPlay } from "../scene/play";
import { documentKind, documentSuffix } from "../scene/scene-document";
import { scriptSuffix, uiScriptSuffix } from "../scripts/template";

const newAssets = {
	scene: { get title() { return t(text.newScene); }, get name() { return t(text.defaultSceneName); }, suffix: documentSuffix.scene },
	prefab: { get title() { return t(text.newPrefab); }, get name() { return t(text.defaultPrefabName); }, suffix: documentSuffix.prefab },
	material: { get title() { return t(text.newMaterial); }, get name() { return t(text.defaultMaterialName); }, suffix: materialSuffix },
	script: { get title() { return t(text.newScript); }, name: "NewScript", suffix: scriptSuffix },
	ui: { get title() { return t(text.newUIScript); }, name: "NewUI", suffix: uiScriptSuffix },
};

const [assetCreation, setAssetCreation] = createSignal<{ kind: CreatableAssetKind; folder: string }>();
const [assetCreationError, setAssetCreationError] = createSignal("");
const [picker, setPicker] = createSignal<"scene" | "prefab" | "instantiate">();
const [startupPicker, setStartupPicker] = createSignal<{ initialPath?: string; play: boolean }>();
const [projectDialog, setProjectDialog] = createSignal<{ kind: "import" | "folder"; folder?: string }>();
export function openPrefabDialog() { setPicker("prefab"); }
export function openSceneDialog() { setPicker("scene"); }
export function instantiatePrefabDialog() { setPicker("instantiate"); }
export function openImportDialog(folder?: string) { setProjectDialog({ kind: "import", folder }); }
export function openFolderDialog(folder?: string) { setProjectDialog({ kind: "folder", folder }); }
export function canCloseEditor() {
	stopPlay();
	return canCloseScene(Boolean(assetCreation()));
}

export function openStartupSceneDialog(play = false) {
	if (!hasProject() || playback() || hasActiveOverlay()) return;
	try {
		const reference = projects.startupScene();
		const path = reference && projects.assetPath(reference);
		if (play && reference && path) {
			void startPlay(reference);
			return;
		}
		const current = document();
		const initialPath = path || (current.kind === "scene" ? current.path : undefined);
		setStartupPicker({ initialPath, play });
	} catch (error) {
		reportPlayError(error);
	}
}

export function openCreateAssetDialog(kind: CreatableAssetKind, folder: string) {
	setAssetCreationError("");
	setAssetCreation({ kind, folder });
}

function createAsset(kind: CreatableAssetKind, path: string) {
	try {
		if (typeof kind === "object") projects.createNativeAsset(path);
		else if (kind === "material") projects.createMaterial(path);
		else if (kind === "script" || kind === "ui") projects.createScript(path);
		else {
			const created = createDocument(kind);
			created.root.setName(basename(path).slice(0, -documentSuffix[kind].length));
			projects.saveDocument(path, kind, created.root, undefined, created.resources);
		}
		batch(() => {
			updateProject();
			selectAsset(path);
			select(undefined);
			setAssetCreation(undefined);
		});
	} catch (error) {
		setAssetCreationError(errorMessage(error));
	}
}

export function EditorDialogs() {
	const closePicker = () => {
		setPicker(undefined);
		setStartupPicker(undefined);
		globalThis.__vibeUI.document.getElementById("editor-menu-file")?.focus();
	};
	return (
		<div class="editor-dialog-slot">
			<Show when={projectDialog()} keyed>{request => (
				<ProjectDialog kind={request.kind} initialFolder={request.folder} close={() => setProjectDialog(undefined)} />
			)}</Show>
			<Show when={picker() === "scene"}>
				<OpenSceneDialog openScene={path => { closePicker(); editor.openDocument(path, "scene"); }}
					close={closePicker} />
			</Show>
			<Show when={startupPicker()} keyed>{request => (
				<OpenSceneDialog title={t(text.setStartupScene)} initialPath={request.initialPath}
					confirmLabel={t(request.play ? text.play : text.apply)} close={closePicker} openScene={path => {
						closePicker();
						try {
							const reference = projects.setStartupScene(path);
							if (request.play) void startPlay(reference);
						} catch (error) {
							reportPlayError(error);
						}
					}} />
			)}</Show>
			<Show when={picker() === "prefab" || picker() === "instantiate"}>
				<MenuOverlay dismiss={closePicker} modal initialFocus="editor-prefab-cancel">
					<div class="scene-dialog-frame">
						<div class="scene-dialog prefab-dialog" role="dialog" aria-modal="true" aria-label={picker() === "prefab" ? t(text.openPrefab) : t(text.instantiatePrefab)}>
							<div class="scene-dialog-title">{picker() === "prefab" ? t(text.openPrefab) : t(text.instantiatePrefab)}</div>
							<div class="prefab-list">
								<For each={prefabFiles()}>{entry => (
									<button onClick={() => {
										const mode = picker();
										closePicker();
										if (mode === "prefab") editor.openDocument(entry.path, "prefab");
										else editor.instantiatePrefab(entry.path);
									}}>{entry.path}</button>
								)}</For>
							</div>
							<div class="row scene-dialog-actions">
								<button id="editor-prefab-cancel" onClick={closePicker}>{t(text.cancel)}</button>
							</div>
						</div>
					</div>
				</MenuOverlay>
			</Show>
			<Show when={confirmChange()} keyed>{change => (
				<MenuOverlay dismiss={() => setConfirmChange(undefined)} modal initialFocus="editor-keep-editing">
					<div class="scene-dialog-frame">
						<div class="scene-dialog document-dialog" role="dialog" aria-modal="true" aria-label={t(text.unsavedChanges)}>
							<div class="scene-dialog-title">{t(text.saveChanges)}</div>
							<span class="document-dialog-text">{t(text.unsavedDocument, { name: document().path ?? document().root.name() })}</span>
							<div class="row scene-dialog-actions">
								<button id="editor-keep-editing" onClick={() => setConfirmChange(undefined)}>{t(text.cancel)}</button>
								<button onClick={() => { setConfirmChange(undefined); change.run(); }}>{t(text.discardChanges)}</button>
								<Show when={hasProject()}>
									<button class="primary-action" onClick={() => { setConfirmChange(undefined); editor.save(change.run); }}>{t(text.save)}</button>
								</Show>
							</div>
						</div>
					</div>
				</MenuOverlay>
			)}</Show>
			<Show when={assetCreation()} keyed>{request => {
				const config = typeof request.kind === "object" ? request.kind : newAssets[request.kind];
				const { name, suffix } = config;
				return <SaveDocumentDialog title={config.title} initialName={name + suffix}
					initialFolder={request.folder} suffix={suffix} error={assetCreationError()}
					save={path => createAsset(request.kind, path)} close={() => setAssetCreation(undefined)} />;
			}}</Show>
			<Show when={saveRequest()} keyed>{request => {
				const name = document().root.name().replace(/[\\/:\x00-\x1f]/g, "_").replace(/^\.+/, "").trim() || request.kind;
				const suffix = documentSuffix[request.kind];
				const existing = documentKind(name);
				const stem = existing ? name.slice(0, -documentSuffix[existing].length) : name;
				return <SaveDocumentDialog title={request.kind === "scene" ? t(text.saveScene) : t(text.savePrefab)}
					initialName={stem + suffix} suffix={suffix} error={documentError()} save={path => {
						if (!editor.saveTo(path)) return;
						setSaveRequest(undefined);
						request.afterSave?.();
					}} close={() => { setSaveRequest(undefined); setDocumentError(""); }} />;
			}}</Show>
		</div>
	);
}
