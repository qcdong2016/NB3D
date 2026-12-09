import { editorAsset } from "./paths";
import { batch, createMemo, createSignal, Show } from "solid-js";

import { TreeView, type TreeItem } from "./ui/tree-view";
import { MenuOverlay } from "./menu";
import { assets, assetError, project, selectAsset, selectedAsset } from "./project";
import { assetDirectories, type AssetEntry } from "./assets/database";

type Entry = { path: string; name: string; directory: boolean; asset?: AssetEntry };

const fileIcons: Record<string, string> = {
	audio: "mp3 ogg wav flac m4a",
	binary: "bin dat",
	config: "ini cfg conf toml",
	csv: "csv tsv",
	font: "ttf otf ttc woff woff2",
	image: "png jpg jpeg gif bmp tga webp svg ico dds",
	json: "json jsonc",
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

function fileItem(entry: Entry, list: (path: string) => Entry[], scenesOnly: boolean): TreeItem<Entry> {
	return {
		key: entry.path,
		label: entry.name,
		value: entry,
		children: entry.directory ? () => list(entry.path)
			.filter(child => !scenesOnly || child.directory || child.name.toLowerCase().endsWith(".json"))
			.map(child => fileItem(child, list, scenesOnly)) : undefined,
	};
}

function ResourceTree(props: { scenesOnly?: boolean; selected?: string; select: (file: Entry) => void }) {
	const items = createMemo(() => {
		const managed = project();
		if (!managed) return [fileItem({ path: ".", name: "资源", directory: true }, listEntries, Boolean(props.scenesOnly))];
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
		return assetDirectories.map(root => fileItem({ path: root, name: root, directory: true },
			path => byParent.get(path) ?? [], Boolean(props.scenesOnly)));
	});
	return <TreeView items={items()}
		label={props.scenesOnly ? "场景文件" : "文件浏览器"}
		expandInitially={props.scenesOnly ? ["./scene", "scene", "Assets/Scenes"] : undefined}
		expandRequest={props.selected ? { key: props.selected.slice(0, props.selected.lastIndexOf("/")) } : undefined}
		branchAction="expand" emptyBranch={props.scenesOnly ? "无场景文件" : "空文件夹"}
		selectedKey={props.selected} onSelect={item => props.select(item.value)}
		renderIcon={(item, expanded) => <img class="editor-tree-icon" src={iconPath(item.value, expanded)} alt="" />} />;
}

export function OpenSceneDialog(props: { openScene: (path: string) => boolean; close: () => void }) {
	const [file, setFile] = createSignal<Entry>();
	const [failed, setFailed] = createSignal(false);
	return (
		<MenuOverlay dismiss={props.close} modal initialFocus="editor-open-scene-cancel">
			<div class="scene-dialog-frame">
				<div id="editor-open-scene-dialog" class="scene-dialog" role="dialog" aria-label="打开场景" aria-modal="true">
					<div class="scene-dialog-title">打开场景</div>
					<ResourceTree scenesOnly selected={file()?.path} select={entry => batch(() => { setFile(entry); setFailed(false); })} />
					<Show when={failed()}><span class="editor-error" role="alert">无法打开所选场景</span></Show>
					<div class="row scene-dialog-actions">
						<span class="scene-dialog-path">{file()?.path ?? "选择 JSON 场景文件"}</span>
						<button id="editor-open-scene-confirm" class="primary-action" disabled={!file()} onClick={() => {
							const entry = file();
							if (!entry) return;
							if (props.openScene(entry.path)) props.close();
							else setFailed(true);
						}}>打开</button>
						<button id="editor-open-scene-cancel" onClick={props.close}>取消</button>
					</div>
				</div>
			</div>
		</MenuOverlay>
	);
}

export function FileTree(props: { openScene: (path: string) => boolean; importResource: () => void }) {
	const [looseFile, setLooseFile] = createSignal<Entry>();
	const [error, setError] = createSignal("");
	const asset = () => project() ? assets().find(entry => entry.path === selectedAsset()) : undefined;
	const path = () => project() ? asset()?.path : looseFile()?.path;
	const scene = () => path()?.toLowerCase().endsWith(".json");
	return (
		<>
			<Show when={project()}>
				<div class="row editor-toolbar">
					<button id="file-import-resource" onClick={props.importResource}>导入资源</button>
					<span class="editor-tree-name">{project()?.name}</span>
				</div>
			</Show>
			<Show when={scene() && path()} keyed>{entry => (
				<div class="row editor-toolbar">
					<button onClick={() => setError(props.openScene(entry) ? "" : "无法打开场景文件")}>打开场景</button>
					<span class="editor-tree-name">{entry.slice(entry.lastIndexOf("/") + 1)}</span>
				</div>
			)}</Show>
			<Show when={project() ? assetError() || error() : error()}><span class="editor-error">{assetError() || error()}</span></Show>
			<Show when={Boolean(project())} keyed fallback={
				<ResourceTree selected={looseFile()?.path} select={entry => batch(() => { setLooseFile(entry); setError(""); })} />
			}>
				<ResourceTree selected={selectedAsset()} select={entry => batch(() => { selectAsset(entry.path); setError(""); })} />
			</Show>
			<Show when={asset()} keyed>{entry => (
				<div class="asset-details" id="asset-details">
					<Show when={entry.imported?.kind === "texture" && entry.artifact ? entry.imported : undefined}>{imported => {
						const scale = Math.min(84 / imported().width, 60 / imported().height);
						return <img class="asset-preview" src={entry.artifact!} alt=""
							style={{ width: (imported().width * scale) + "px", height: (imported().height * scale) + "px" }} />;
					}}</Show>
					<div class="asset-fields">
						<span>{entry.importer}</span>
						<Show when={entry.imported}>{result => {
							const info = result();
							return <span>{info.kind === "mesh"
								? `${info.triangles} 个三角形 · ${info.vertices} 个顶点`
								: `${info.width} × ${info.height} · ${info.format}`}</span>;
						}}</Show>
						<Show when={entry.guid}><span id="asset-guid">{entry.guid}</span></Show>
						<Show when={entry.error}><span class="editor-error">{entry.error}</span></Show>
					</div>
				</div>
			)}</Show>
		</>
	);
}
