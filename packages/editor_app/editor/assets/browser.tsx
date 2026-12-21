import { nativeAssetTypes, type NativeAssetType } from "./native-assets";
import { t } from "../i18n";
import { text } from "../text";
import { createMemo, createSignal, Show } from "solid-js";
import { MenuList, MenuOverlay, type MenuEntry } from "../menu";
import { assetError, assetReveal, project, refreshAssets, selectAsset, selectedAsset, selectedModelSubasset, setAssetError } from "../project/state";
import { projects } from "../project/store";
import type { PointerEvent } from "../runtime/vibe-ui";
import { isDocumentPath, type DocumentKind } from "../scene/scene-document";
import { assetDirectories, errorMessage, internalAssetPath } from "./database";
import { modelSubassetKey } from "../../../core/editor/assets/model-info";
import { parentPath } from "./files";
import type { AssetOperation } from "./operations";
import { ResourceTree, canMove, type ResourceTreeEntry } from "./resource-tree";
import { openInVSCode, revealFile, systemFilePath } from "./reveal-file";

export type CreatableAssetKind = NativeAssetType | DocumentKind | "material" | "script" | "ui";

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
	const [assetRoot] = assetDirectories;
	type Action = { id: string; label: string; run: () => void; group?: string; icon?: string; shortcut?: string; disabled?: boolean };
	const [looseFile, setLooseFile] = createSignal<ResourceTreeEntry>();
	const [clipboard, setClipboard] = createSignal<{ root: string; path: string; operation: "copy" | "move" }>();
	const [deletion, setDeletion] = createSignal<string>();
	const [context, setContext] = createSignal<{ actions: Action[]; creation: Action[]; x: number; y: number }>();
	const closeContext = () => setContext(undefined);
	function open(entry: ResourceTreeEntry) {
		if (isDocumentPath(entry.path)) return props.openDocument(entry.path);
		const root = project()?.root;
		if (!root || entry.subasset || !entry.path.startsWith(assetRoot + "/") || !/\.tsx?$/i.test(entry.path)) return;
		void openInVSCode(root, entry.path).catch(error => {
			if (project()?.root === root) setAssetError(errorMessage(error));
		});
	}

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
		const shared = active && internalAssetPath(entry.path);
		let path = "";
		if (!active) path = Filesystem.absolutePath(entry.path);
		else if (managedAsset) path = active.root + "/" + entry.path;
		else if (shared) path = shared;
		const actions: Action[] = [];
		const creation: Action[] = [];
		if (active && managedAsset && !props.readOnly) {
			const folder = entry.directory ? entry.path : parentPath(entry.path);
			if (!entry.directory && isDocumentPath(entry.path))
				actions.push({ id: "open", label: t(text.open), icon: "\uF06E", run: () => open(entry) });
			creation.push(
				{ id: "create-scene", label: t(text.newScene), icon: "\uF15B", run: () => props.createAsset("scene", folder) },
				{ id: "create-prefab", label: t(text.newPrefabDialog), icon: "\uF12E", run: () => props.createAsset("prefab", folder) },
				{ id: "create-material", label: t(text.newMaterialDialog), icon: "\uF1FC", run: () => props.createAsset("material", folder) },
				...nativeAssetTypes.filter(type => !type.generated).map(type => ({ id: "create-" + type.name, label: type.title, icon: "\uF1BB",
					run: () => props.createAsset(type, folder) })),
				{ id: "create-script", label: t(text.newScriptDialog), icon: "\uF121", run: () => props.createAsset("script", folder) },
				{ id: "create-ui", label: t(text.newUIScript), icon: "\uF2D0", run: () => props.createAsset("ui", folder) },
				{ id: "create-folder", label: t(text.newFolderDialog), icon: "\uF07B", run: () => props.createFolder(folder) },
			);
			actions.push(
				{ id: "new", label: t(text.new), icon: "\uF067", group: "create", run: () => {} },
				{ id: "import", label: t(text.importAssetsDialog), icon: "\uF093", group: "create", run: () => props.importResource(folder) },
			);
			if (entry.path !== assetRoot) actions.push(
				{ id: "cut", label: t(text.cut), icon: "\uF0C4", group: "edit", run: () => setClipboard({ root: active.root, path: entry.path, operation: "move" }) },
				{ id: "copy", label: t(text.copy), icon: "\uF0C5", group: "edit", run: () => setClipboard({ root: active.root, path: entry.path, operation: "copy" }) },
			);
			const copied = clipboard();
			const canPaste = copied?.root === active.root && (copied.operation === "move"
				? canMove(copied.path, folder)
				: folder !== copied.path && !folder.startsWith(copied.path + "/"));
			actions.push({ id: "paste", label: t(text.paste), icon: "\uF0EA", group: "edit", disabled: !canPaste, run: () => {
				if (copied) change(copied.operation, copied.path, folder);
			} });
			if (entry.path !== assetRoot)
				actions.push({ id: "delete", label: t(text.deleteDialog), icon: "\uF1F8", group: "edit", run: () => setDeletion(entry.path) });
		}
		if (active && shared && !entry.directory && !props.readOnly)
			actions.push({ id: "copy", label: t(text.copy), icon: "\uF0C5", group: "edit",
				run: () => setClipboard({ root: active.root, path: entry.path, operation: "copy" }) });
		if (path) {
			actions.push(
				{ id: "reveal", label: t(text.showInFileManager), icon: "\uF07C", group: "system", run: () => {
					void revealFile(path, entry.directory).catch(error => {
						if (project()?.root === active?.root) setAssetError(errorMessage(error));
					});
				} },
				{ id: "copy-path", label: t(text.copyAbsolutePath), icon: "\uF0C5", group: "system", run: () => {
					if (!app.setClipboardText(systemFilePath(path))) setAssetError(t(text.couldNotCopyPath));
				} },
			);
		}
		if (active && !props.readOnly) actions.push({ id: "refresh", label: t(text.refreshAssetDatabase), icon: "\uF021", group: "refresh", run: props.refresh });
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
				const bounds = globalThis.__vibeUI.document.getElementById("editor-overlays")?.getBoundingClientRect() ??
					globalThis.__vibeUI.document.body.getBoundingClientRect();
				const items: MenuEntry[] = menu.actions.map((action, index) => ({
					id: "editor-asset-" + action.id,
					label: action.label,
					icon: action.icon,
					shortcut: action.shortcut,
					disabled: action.disabled,
					separatorBefore: index > 0 && menu.actions[index - 1].group !== action.group,
					children: action.id === "new" ? menu.creation.map(child => ({
						id: "editor-asset-" + child.id, label: child.label, icon: child.icon, run: child.run,
					})) : undefined,
					run: action.run,
				}));
				return <MenuOverlay dismiss={closeContext} initialFocus={"editor-asset-" + menu.actions[0].id}>
					<MenuList ariaLabel={t(text.assetActions)} class="editor-resource-menu" items={items}
					left={Math.max(0, Math.min(menu.x - bounds.left, bounds.width - 256))}
						top={Math.max(0, Math.min(menu.y - bounds.top, bounds.height - 36))}
						maxHeight={Math.max(0, bounds.height - 8)} select={closeContext} />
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
