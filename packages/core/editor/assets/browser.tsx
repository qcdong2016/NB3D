import { t } from "../i18n";
import { text } from "../text";
import { createMemo, createSignal, For, Show } from "solid-js";
import { MenuOverlay } from "../menu";
import { assetError, assetReveal, project, refreshAssets, selectAsset, selectedAsset, selectedModelSubasset, setAssetError } from "../project/state";
import { projects } from "../project/store";
import { editorAsset } from "../runtime/paths";
import type { PointerEvent } from "../runtime/vibe-ui";
import { isDocumentPath, type DocumentKind } from "../scene/scene-document";
import { assetDirectories, errorMessage } from "./database";
import { modelSubassetKey } from "./model-info";
import { parentPath } from "./files";
import type { AssetOperation } from "./operations";
import { ResourceTree, canMove, type ResourceTreeEntry } from "./resource-tree";
import { revealFile, systemFilePath } from "./reveal-file";

export type CreatableAssetKind = DocumentKind | "material" | "script" | "ui";

export function AssetBrowser(props: {
	readOnly?: boolean;
	openDocument: (path: string) => void;
	createAsset: (kind: CreatableAssetKind, folder: string) => void;
	createFolder: (folder: string) => void;
	importResource: (folder: string) => void;
	refresh: () => void;
	inspectAsset: () => void;
	onAssetChange: (operation: AssetOperation, source: string, target?: string) => void;
}) {
	const [assetRoot, internalRoot] = assetDirectories;
	type Action = { id: string; label: string; run: () => void; group?: string; disabled?: boolean };
	const [looseFile, setLooseFile] = createSignal<ResourceTreeEntry>();
	const [clipboard, setClipboard] = createSignal<{ root: string; path: string; operation: "copy" | "move" }>();
	const [deletion, setDeletion] = createSignal<string>();
	const [creating, setCreating] = createSignal(false);
	const [context, setContext] = createSignal<{ actions: Action[]; creation: Action[]; x: number; y: number }>();
	const closeContext = () => { setCreating(false); setContext(undefined); };
	const open = (entry: ResourceTreeEntry) => props.openDocument(entry.path);
	const selectedKey = () => {
		const subasset = selectedModelSubasset();
		return subasset ? modelSubassetKey(subasset) : selectedAsset();
	};
	const expandSelection = createMemo(() => {
		const path = selectedAsset();
		return path ? { key: selectedModelSubasset() ? path : parentPath(path) || path } : undefined;
	});

	function change(operation: AssetOperation, source: string, folder?: string) {
		if (props.readOnly) return false;
		try {
			const target = projects.changeAsset(operation, source, folder);
			if (operation === "move" && clipboard()?.path === source) setClipboard(undefined);
			if (operation === "delete" && clipboard()?.path === source) setClipboard(undefined);
			const refreshed = refreshAssets();
			if (target && refreshed) selectAsset(target);
			props.onAssetChange(operation, source, target);
			return true;
		} catch (error) {
			setAssetError(errorMessage(error));
			return false;
		}
	}

	function openContext(entry: ResourceTreeEntry, event: PointerEvent) {
		const active = project();
		const managedAsset = Boolean(active && (entry.path === assetRoot || entry.path.startsWith(assetRoot + "/")));
		const models = internalRoot + "/Models";
		let path = "";
		if (!active) path = Filesystem.absolutePath(entry.path);
		else if (managedAsset) path = active.root + "/" + entry.path;
		else if (entry.path === models || entry.path.startsWith(models + "/"))
			path = editorAsset(entry.path.slice(internalRoot.length + 1));
		const actions: Action[] = [];
		const creation: Action[] = [];
		if (active && managedAsset && !props.readOnly) {
			const folder = entry.directory ? entry.path : parentPath(entry.path);
			if (!entry.directory && isDocumentPath(entry.path))
				actions.push({ id: "open", label: t(text.open), run: () => open(entry) });
			creation.push(
				{ id: "create-scene", label: t(text.newScene), run: () => props.createAsset("scene", folder) },
				{ id: "create-prefab", label: t(text.newPrefabDialog), run: () => props.createAsset("prefab", folder) },
				{ id: "create-material", label: t(text.newMaterialDialog), run: () => props.createAsset("material", folder) },
				{ id: "create-script", label: t(text.newScriptDialog), run: () => props.createAsset("script", folder) },
				{ id: "create-ui", label: t(text.newUIScript), run: () => props.createAsset("ui", folder) },
				{ id: "create-folder", label: t(text.newFolderDialog), run: () => props.createFolder(folder) },
			);
			actions.push(
				{ id: "new", label: t(text.new), group: "create", run: () => setCreating(true) },
				{ id: "import", label: t(text.importAssetsDialog), group: "create", run: () => props.importResource(folder) },
			);
			if (entry.path !== assetRoot) actions.push(
				{ id: "cut", label: t(text.cut), group: "edit", run: () => setClipboard({ root: active.root, path: entry.path, operation: "move" }) },
				{ id: "copy", label: t(text.copy), group: "edit", run: () => setClipboard({ root: active.root, path: entry.path, operation: "copy" }) },
			);
			const copied = clipboard();
			const canPaste = copied?.root === active.root && (copied.operation === "move"
				? canMove(copied.path, folder)
				: folder !== copied.path && !folder.startsWith(copied.path + "/"));
			actions.push({ id: "paste", label: t(text.paste), group: "edit", disabled: !canPaste, run: () => {
				if (copied) change(copied.operation, copied.path, folder);
			} });
			if (entry.path !== assetRoot)
				actions.push({ id: "delete", label: t(text.deleteDialog), group: "edit", run: () => setDeletion(entry.path) });
		}
		if (path) {
			actions.push(
				{ id: "reveal", label: t(text.showInFileManager), group: "system", run: () => {
					void revealFile(path, entry.directory).catch(error => {
						if (project()?.root === active?.root) setAssetError(errorMessage(error));
					});
				} },
				{ id: "copy-path", label: t(text.copyAbsolutePath), group: "system", run: () => {
					if (!app.setClipboardText(systemFilePath(path))) setAssetError(t(text.couldNotCopyPath));
				} },
			);
		}
		if (active && !props.readOnly) actions.push({ id: "refresh", label: t(text.refreshAssetDatabase), group: "refresh", run: props.refresh });
		if (actions.length) setContext({ actions, creation, x: event.clientX, y: event.clientY });
	}

	return (
		<>
			<Show when={assetError()}><span class="editor-error">{assetError()}</span></Show>
			<Show when={project()?.root} keyed fallback={
				<ResourceTree selected={looseFile()?.path} select={setLooseFile} open={open} contextMenu={openContext} />
			}>
				<ResourceTree selected={selectedKey()} expandSelection={expandSelection()} revealRequest={assetReveal()} flashRefresh select={entry => {
					selectAsset(entry.path, entry.subasset);
					if (entry.asset && !entry.directory) props.inspectAsset();
				}} open={open} move={props.readOnly ? undefined : (source, folder) => change("move", source, folder)} contextMenu={openContext} backgroundMenu={event =>
					openContext({ path: assetRoot, name: assetRoot, directory: true }, event)} />
			</Show>
			<Show when={context()} keyed>{menu => {
				const bounds = globalThis.__vibeUI.document.body.getBoundingClientRect();
				const height = Math.min(bounds.height, menu.actions.length * 28 + 30);
				const left = Math.max(0, Math.min(menu.x, bounds.width - 208));
				const top = Math.max(0, Math.min(menu.y, bounds.height - height));
				const newIndex = menu.actions.findIndex(action => action.id === "new");
				return <MenuOverlay dismiss={closeContext} initialFocus={"editor-asset-" + menu.actions[0].id}>
					<div class="menu-popup editor-resource-menu" role="menu" aria-label={t(text.assetActions)}
						style={{ left: Math.max(0, Math.min(menu.x, bounds.width - 208)) + "px",
							top: Math.max(0, Math.min(menu.y, bounds.height - height)) + "px",
							"max-height": height + "px" }}>
							<For each={menu.actions}>{(action, index) => (<>
								<Show when={index() > 0 && menu.actions[index() - 1].group !== action.group}>
									<div class="resource-menu-separator" role="separator" />
								</Show>
								<button id={"editor-asset-" + action.id} class="menu-item" role="menuitem" disabled={action.disabled}
									aria-haspopup={action.id === "new" ? "menu" : undefined}
									aria-expanded={action.id === "new" ? creating() : undefined}
									onMouseEnter={() => setCreating(action.id === "new")} onClick={() => {
									if (action.id !== "new") closeContext();
								action.run();
								}}><span>{action.label}</span><Show when={action.id === "new"}><span aria-hidden="true">▸</span></Show></button>
							</>)}</For>
					</div>
						<Show when={creating()}>
							<div class="menu-popup editor-resource-menu" role="menu" aria-label={t(text.new)} style={{
								left: (left + 416 <= bounds.width ? left + 208 : Math.max(0, left - 208)) + "px",
								top: Math.min(top + newIndex * 28, Math.max(0, bounds.height - (menu.creation.length * 28 + 10))) + "px",
							}}>
								<For each={menu.creation}>{action => (
									<button id={"editor-asset-" + action.id} class="menu-item" role="menuitem"
										onClick={() => { closeContext(); action.run(); }}>{action.label}</button>
								)}</For>
							</div>
						</Show>
				</MenuOverlay>;
			}}</Show>
				<Show when={deletion()} keyed>{path => (
					<MenuOverlay modal dismiss={() => setDeletion(undefined)} initialFocus="editor-asset-cancel-delete">
						<div class="scene-dialog-frame"><div class="scene-dialog" role="dialog" aria-label={t(text.deleteAssets)}>
								<div class="scene-dialog-title">{t(text.permanentlyDeleteTheAsset)}</div>
							<span>{path}</span>
							<div class="row scene-dialog-actions">
								<button id="editor-asset-cancel-delete" onClick={() => setDeletion(undefined)}>{t(text.cancel)}</button>
								<button id="editor-asset-confirm-delete" onClick={() => {
									setDeletion(undefined);
									change("delete", path);
								}}>{t(text.delete)}</button>
							</div>
						</div></div>
					</MenuOverlay>
				)}</Show>
		</>
	);
}
