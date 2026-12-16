import { t } from "../i18n";
import { text } from "../text";
import { onCleanup, onMount, Show } from "solid-js";
import { AssetBrowser } from "../assets/browser";
import { AssetPreviewPanel } from "../assets/preview-panel";
import { ModelSubassetDetails, modelSubassetType } from "../assets/subasset-preview";
import { modelSubassetName } from "../assets/model-info";
import { DetailSection } from "../ui/property-fields";
import { AssetInspector } from "../inspector/asset-inspector";
import { Inspector } from "../inspector/node-inspector";
import { selectedAssetEntry, selectedModelSubasset } from "../project/state";
import { bindEditorLeave, document, editor, markDirty, refreshTransform, resourceIssues, resourceRevision, select, selection, transformRevision } from "../scene/editor-scene";
import { SceneTree } from "../scene/hierarchy";
import { bumpNames } from "../scene/hierarchy-items";
import { SceneViewport } from "../scene/viewport";
import { FloatingWindow } from "../ui/floating-window";
import { EditorDialogs, openCreateAssetDialog, openFolderDialog, openImportDialog } from "./dialogs";
import { mountEditorDock } from "./layout";

export function EditorView(props: { leave: () => void; refreshAssets: () => void }) {
	bindEditorLeave(props.leave);
	const inspectedAsset = () => {
		const entry = selectedAssetEntry();
		return entry && !entry.directory ? entry : undefined;
	};
	onMount(() => {
		onCleanup(mountEditorDock());
	});
	return (
		<div class="editor-workspace">
			<div id="dock-area" class="stage editor-stage">
				<FloatingWindow id="editor-hierarchy" title={t(text.hierarchy)} dockOnly>
					<Show when={document()} keyed>
						{current => <SceneTree node={current.root} />}
					</Show>
				</FloatingWindow>
				<FloatingWindow id="editor-inspector" title={t(text.inspector)} dockOnly>
					<Show when={selection()} keyed fallback={
						<Show when={selectedModelSubasset()} keyed fallback={
							<Show when={inspectedAsset()?.path} keyed>
								<AssetInspector entry={inspectedAsset()!} onSaved={() => editor.refreshReferences()} />
							</Show>
						}>{item => <DetailSection title={modelSubassetName(item)}>
							<span>{modelSubassetType(item)}</span>
							<ModelSubassetDetails item={item} />
							<span>UUID {item.guid}</span>
						</DetailSection>}</Show>
					}>
						{item => {
							const current = document();
							return <Inspector node={item.value} resources={current.resources} resourceRevision={resourceRevision()}
								resourceErrors={resourceIssues().filter(issue => issue.node.id() === item.value.id()).map(issue => issue.message)}
								onResourceEdit={() => editor.resourceEdited()}
								onEdit={markDirty} onRename={() => { markDirty(); bumpNames(value => value + 1); }}
								transformRevision={transformRevision()} onTransform={refreshTransform} />;
						}}
					</Show>
				</FloatingWindow>
				<FloatingWindow id="editor-preview" title={t(text.preview)} dockOnly>
					<AssetPreviewPanel />
				</FloatingWindow>
				<FloatingWindow id="editor-files" title={t(text.assetBrowser)} dockOnly>
					<AssetBrowser openDocument={path => editor.openDocument(path)} inspectAsset={() => select(undefined)}
						onAssetChange={(operation, source, target) => {
							const current = document();
							const path = current.path;
							if (operation !== "copy" && path && (path === source || path.startsWith(source + "/"))) {
								current.path = target ? target + path.slice(source.length) : undefined;
								if (!target) {
									current.hash = undefined;
									markDirty();
								}
							}
							editor.refreshReferences();
						}}
						createFolder={openFolderDialog} importResource={openImportDialog} refresh={props.refreshAssets}
						createAsset={openCreateAssetDialog} />
				</FloatingWindow>
				<FloatingWindow id="editor-scene" title={t(text.viewport)} dockOnly>
					<Show when={document()} keyed>
						<SceneViewport />
					</Show>
				</FloatingWindow>
			</div>
			<EditorDialogs />
		</div>
	);
}
