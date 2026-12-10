import { documentSuffix, isDocumentPath } from "./scene-document";
import { editorAsset } from "./paths";
import { revealFile, systemFilePath } from "./reveal-file";
import { createMemo, createSignal, For, Show } from "solid-js";

import { TreeView, type TreeItem } from "./ui/tree-view";
import { MenuOverlay } from "./menu";
import { assets, assetError, flashingAssets, project, refreshAssets, selectAsset, selectedAsset, setAssetError } from "./project";
import type { AssetOperation } from "./assets/operations";
import { clearAssetDrop, findAssetDrop } from "./assets/drag";
import { assetDirectories, errorMessage, type AssetEntry } from "./assets/database";
import { parentPath } from "./assets/files";
import { projects } from "./project-store";
import type { PointerEvent } from "./vibe-ui";

type Entry = { path: string; name: string; directory: boolean; asset?: AssetEntry };

const fileIcons: Record<string, string> = {
	audio: "mp3 ogg wav flac m4a",
	binary: "bin dat",
	config: "ini cfg conf toml",
	csv: "csv tsv",
	font: "ttf otf ttc woff woff2",
	image: "png jpg jpeg gif bmp tga webp svg ico dds",
	json: "json jsonc prefab material",
	log: "log",
	markdown: "md markdown",
	shaderslang: "slang",
	text: "txt",
	video: "mp4 mov avi webm",
	xml: "xml",
	yaml: "yaml yml",
	zip: "zip rar 7z gz",
};
const iconByExtension = new Map(Object.entries(fileIcons).flatMap(([icon, extensions]) =>
	extensions.split(" ").map(ext => [ext, "file_type_" + icon] as const),
));
const folderTheme = new Map([
	["assets", "asset"], ["audio", "audio"], ["sound", "audio"], ["music", "audio"],
	["config", "config"], ["fonts", "fonts"], ["images", "images"], ["textures", "images"],
]);

function iconPath(entry: Entry, expanded: boolean) {
	if (!entry.directory) {
		const ext = entry.name.slice(entry.name.lastIndexOf(".") + 1).toLowerCase();
		const icon = entry.name.includes(".") ? iconByExtension.get(ext) : undefined;
		return editorAsset("editor-icons/" + (icon ?? "default_file") + ".svg");
	}
	const theme = folderTheme.get(entry.name.toLowerCase());
	const icon = (entry.path === "." || assetDirectories.some(root => root === entry.path)) ? "default_root_folder" : theme ? "folder_type_" + theme : "default_folder";
	return editorAsset("editor-icons/" + icon + (expanded ? "_opened" : "") + ".svg");
}

function listEntries(directory: string): Entry[] {
	return Filesystem.list(directory, true).map(entry => {
		const directory = entry.endsWith("/");
		const path = directory ? entry.slice(0, -1) : entry;
		return { path, name: path.slice(path.lastIndexOf("/") + 1), directory };
	}).sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name));
}

function fileItem(entry: Entry, list: (path: string) => Entry[], filter: (entry: Entry) => boolean): TreeItem<Entry> {
	return {
		key: entry.path,
		label: entry.name,
		value: entry,
		children: entry.directory ? () => list(entry.path)
			.filter(child => child.directory || filter(child))
			.map(child => fileItem(child, list, filter)) : undefined,
	};
}

function ResourceTree(props: {
	scenesOnly?: boolean;
	saveLocation?: { key: string };
	saveSuffix?: string;
	reveal?: { key: string };
	flashRefresh?: boolean;
	selected?: string;
	select: (file: Entry) => void;
	open?: (file: Entry) => void;
	contextMenu?: (file: Entry, event: PointerEvent) => void;
	backgroundMenu?: (event: PointerEvent) => void;
	move?: (source: string, folder: string) => boolean;
}) {
	const saving = Boolean(props.saveLocation);
	const filter = (file: Entry) => {
		if (saving) return file.path.toLowerCase().endsWith(props.saveSuffix ?? documentSuffix);
		return !props.scenesOnly || (isDocumentPath(file.path) && (!project() || projects.documentKind(file.path) === "scene"));
	};
	const items = createMemo(() => {
		const managed = project();
		if (!managed) return [fileItem({ path: ".", name: "资源", directory: true }, listEntries, filter)];
		const byParent = new Map<string, Entry[]>();
		for (const asset of assets()) {
			const slash = asset.path.lastIndexOf("/");
			const parent = asset.path.slice(0, slash);
			const entries = byParent.get(parent) ?? [];
			entries.push({ path: asset.path, name: asset.path.slice(slash + 1), directory: asset.directory, asset });
			byParent.set(parent, entries);
		}
		for (const entries of byParent.values())
			entries.sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name));
		const roots = saving ? [assetDirectories[0]] : assetDirectories;
		return roots.map(root => fileItem({ path: root, name: root, directory: true },
			path => byParent.get(path) ?? [], filter));
	});
	return <TreeView items={items()}
		label={saving ? "保存目录与文件" : props.scenesOnly ? "场景文件" : "文件浏览器"}
		expandInitially={props.scenesOnly ? ["./scene", "scene", "Assets/Scenes"] : undefined}
		expandRequest={props.saveLocation ?? props.reveal}
		emptyBranch={props.scenesOnly ? "无场景文件" : "空文件夹"}
		highlightRow={props.flashRefresh ? (item, expanded) => {
			const paths = flashingAssets();
			if (paths.has(item.key)) return true;
			if (item.value.directory && !expanded) {
				for (const path of paths) if (path.startsWith(item.key + "/")) return true;
			}
			return false;
		} : undefined}
		selectedKey={props.selected} onSelect={item => {
			if (!props.scenesOnly || !item.value.directory) props.select(item.value);
		}}
		onDoubleClick={item => {
			if (item.value.directory ? saving : isDocumentPath(item.value.path)) props.open?.(item.value);
		}}
		onContextMenu={props.contextMenu ? (item, event) => props.contextMenu?.(item.value, event) : undefined}
		onBackgroundContextMenu={props.backgroundMenu}
		drag={!props.scenesOnly && !saving && project() ? {
			canDrag: item => Boolean((props.move && item.key.startsWith(assetDirectories[0] + "/")) ||
				item.value.asset?.imported || item.value.asset?.material),
			reorder: props.move ? {
				insideOnly: true,
				canDrop: (source, target) => target.value.directory && canMove(source.key, target.key),
				drop: (source, target) => props.move!(source.key, target.key),
			} : undefined,
			findDrop: (item, event) => item.value.asset && findAssetDrop(item.value.asset, event.clientX, event.clientY),
			onEnd: clearAssetDrop,
			allowPreviewOverflow: true,
		} : undefined}
		renderIcon={(item, expanded) => <img class="editor-tree-icon" src={iconPath(item.value, expanded)} alt="" />} />;
}

function canMove(source: string, folder: string) {
	const [root] = assetDirectories;
	return source.startsWith(root + "/") && (folder === root || folder.startsWith(root + "/")) &&
		folder !== parentPath(source) && folder !== source && !folder.startsWith(source + "/");
}

export function SaveDocumentDialog(props: {
	title: string;
	initialName: string;
	initialFolder?: string;
	suffix?: string;
	error: string;
	save: (path: string) => void;
	close: () => void;
}) {
	const root = assetDirectories[0];
	const entry = assets().find(asset => asset.path === selectedAsset() && asset.path.startsWith(root + "/"));
	const [folder, setFolder] = createSignal(props.initialFolder ?? (entry ? (entry.directory ? entry.path : parentPath(entry.path)) : root));
	const [selected, setSelected] = createSignal(folder());
	const [expandRequest, expand] = createSignal({ key: folder() });
	const [name, setName] = createSignal(props.initialName);
	const [validationError, setValidationError] = createSignal("");
	const breadcrumb = createMemo(() => {
		const parts = folder().split("/");
		return parts.map((name, index) => ({ name, path: parts.slice(0, index + 1).join("/") }));
	});

	function chooseFolder(path: string) {
		setFolder(path);
		setSelected(path);
		expand({ key: path });
	}

	function select(entry: Entry) {
		setSelected(entry.path);
		setFolder(entry.directory ? entry.path : parentPath(entry.path));
		if (!entry.directory) setName(entry.name);
		setValidationError("");
	}

	function submit() {
		const entered = name().trim();
		if (!entered || entered.startsWith(".") || /[\\/:\x00-\x1f]/.test(entered)) {
			setValidationError("请输入有效的文件名");
			return;
		}
		setValidationError("");
		const suffix = props.suffix ?? documentSuffix;
		props.save(folder() + "/" + (entered.toLowerCase().endsWith(suffix) ? entered : entered + suffix));
	}

	return (
		<MenuOverlay dismiss={props.close} modal initialFocus="editor-document-name">
			<div class="scene-dialog-frame">
				<div id="editor-save-document-dialog" class="scene-dialog save-document-dialog" role="dialog" aria-modal="true" aria-label={props.title}>
					<div class="scene-dialog-title">{props.title}</div>
					<div class="row save-document-location" aria-label="保存位置">
						<For each={breadcrumb()}>{(part, index) => (
							<>
								<Show when={index() > 0}><span aria-hidden="true">/</span></Show>
								<button onClick={() => chooseFolder(part.path)}>{part.name}</button>
							</>
						)}</For>
					</div>
					<ResourceTree selected={selected()} saveLocation={expandRequest()} saveSuffix={props.suffix} select={select}
						open={entry => { if (entry.directory) chooseFolder(entry.path); }} />
					<div class="row save-document-name">
						<span>文件名</span>
						<input id="editor-document-name" class="editor-detail-input" aria-label="文件名"
							value={name()} onInput={event => { setName(event.currentTarget.value); setValidationError(""); }}
							onChange={submit} />
					</div>
					<Show when={validationError() || props.error}>
						<span class="editor-error save-document-error" role="alert">{validationError() || props.error}</span>
					</Show>
					<div class="row scene-dialog-actions">
						<button onClick={props.close}>取消</button>
						<button id="editor-document-save" class="primary-action" disabled={!name().trim()} onClick={submit}>保存</button>
					</div>
				</div>
			</div>
		</MenuOverlay>
	);
}

export function OpenSceneDialog(props: { openScene: (path: string) => void; close: () => void }) {
	const [file, setFile] = createSignal<Entry>();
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

export function FileTree(props: {
	openDocument: (path: string) => void;
	createAsset: (kind: "prefab" | "material", folder: string) => void;
	createFolder: (folder: string) => void;
	importResource: (folder: string) => void;
	refresh: () => void;
	inspectAsset: () => void;
	onAssetChange: (operation: AssetOperation, source: string, target?: string) => void;
}) {
	const [assetRoot, internalRoot] = assetDirectories;
	type Action = { id: string; label: string; run: () => void; group?: string; disabled?: boolean };
	const [looseFile, setLooseFile] = createSignal<Entry>();
	const [clipboard, setClipboard] = createSignal<{ root: string; path: string; operation: "copy" | "move" }>();
	const [deletion, setDeletion] = createSignal<string>();
	const [creating, setCreating] = createSignal(false);
	const [context, setContext] = createSignal<{ actions: Action[]; creation: Action[]; x: number; y: number }>();
	const closeContext = () => { setCreating(false); setContext(undefined); };
	const open = (entry: Entry) => props.openDocument(entry.path);
	const reveal = createMemo(() => {
		const path = selectedAsset();
		return path ? { key: parentPath(path) || path } : undefined;
	});

	function change(operation: AssetOperation, source: string, folder?: string) {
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

	function openContext(entry: Entry, event: PointerEvent) {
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
		if (active && managedAsset) {
			const folder = entry.directory ? entry.path : parentPath(entry.path);
			if (!entry.directory && isDocumentPath(entry.path))
				actions.push({ id: "open", label: "打开", run: () => open(entry) });
			creation.push(
				{ id: "create-prefab", label: "新建 Prefab…", run: () => props.createAsset("prefab", folder) },
				{ id: "create-material", label: "新建材质…", run: () => props.createAsset("material", folder) },
				{ id: "create-folder", label: "新建文件夹…", run: () => props.createFolder(folder) },
			);
			actions.push(
				{ id: "new", label: "新建", group: "create", run: () => setCreating(true) },
				{ id: "import", label: "导入资源…", group: "create", run: () => props.importResource(folder) },
			);
			if (entry.path !== assetRoot) actions.push(
				{ id: "cut", label: "剪切", group: "edit", run: () => setClipboard({ root: active.root, path: entry.path, operation: "move" }) },
				{ id: "copy", label: "复制", group: "edit", run: () => setClipboard({ root: active.root, path: entry.path, operation: "copy" }) },
			);
			const copied = clipboard();
			const canPaste = copied?.root === active.root && (copied.operation === "move"
				? canMove(copied.path, folder)
				: folder !== copied.path && !folder.startsWith(copied.path + "/"));
			actions.push({ id: "paste", label: "粘贴", group: "edit", disabled: !canPaste, run: () => {
				if (copied) change(copied.operation, copied.path, folder);
			} });
			if (entry.path !== assetRoot)
				actions.push({ id: "delete", label: "删除…", group: "edit", run: () => setDeletion(entry.path) });
		}
		if (path) {
			actions.push(
				{ id: "reveal", label: "在系统文件管理器中显示", group: "system", run: () => {
					void revealFile(path, entry.directory).catch(error => {
						if (project()?.root === active?.root) setAssetError(errorMessage(error));
					});
				} },
				{ id: "copy-path", label: "复制绝对路径", group: "system", run: () => {
					if (!app.setClipboardText(systemFilePath(path))) setAssetError("无法复制路径");
				} },
			);
		}
		if (active) actions.push({ id: "refresh", label: "刷新资源库", group: "refresh", run: props.refresh });
		if (actions.length) setContext({ actions, creation, x: event.clientX, y: event.clientY });
	}

	return (
		<>
			<Show when={assetError()}><span class="editor-error">{assetError()}</span></Show>
			<Show when={project()?.root} keyed fallback={
				<ResourceTree selected={looseFile()?.path} select={setLooseFile} open={open} contextMenu={openContext} />
			}>
				<ResourceTree selected={selectedAsset()} reveal={reveal()} flashRefresh select={entry => {
					selectAsset(entry.path);
					if (entry.asset && !entry.directory) props.inspectAsset();
				}} open={open} move={(source, folder) => change("move", source, folder)} contextMenu={openContext} backgroundMenu={event =>
					openContext({ path: assetRoot, name: assetRoot, directory: true }, event)} />
			</Show>
			<Show when={context()} keyed>{menu => {
				const bounds = globalThis.__vibeUI.document.body.getBoundingClientRect();
				const height = Math.min(bounds.height, menu.actions.length * 28 + 30);
				const left = Math.max(0, Math.min(menu.x, bounds.width - 208));
				const top = Math.max(0, Math.min(menu.y, bounds.height - height));
				const newIndex = menu.actions.findIndex(action => action.id === "new");
				return <MenuOverlay dismiss={closeContext} initialFocus={"editor-asset-" + menu.actions[0].id}>
					<div class="menu-popup editor-resource-menu" role="menu" aria-label="资源操作"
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
							<div class="menu-popup editor-resource-menu" role="menu" aria-label="新建" style={{
								left: (left + 416 <= bounds.width ? left + 208 : Math.max(0, left - 208)) + "px",
								top: Math.min(top + newIndex * 28, Math.max(0, bounds.height - 94)) + "px",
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
						<div class="scene-dialog-frame"><div class="scene-dialog" role="dialog" aria-label="删除资源">
								<div class="scene-dialog-title">永久删除资源？</div>
							<span>{path}</span>
							<div class="row scene-dialog-actions">
								<button id="editor-asset-cancel-delete" onClick={() => setDeletion(undefined)}>取消</button>
								<button id="editor-asset-confirm-delete" onClick={() => {
									setDeletion(undefined);
									change("delete", path);
								}}>删除</button>
							</div>
						</div></div>
					</MenuOverlay>
				)}</Show>
		</>
	);
}
