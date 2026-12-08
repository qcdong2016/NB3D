import { batch, createSignal, Show } from "solid-js";

import { TreeView, type TreeItem } from "./tree-view";
import { MenuOverlay } from "./menu";

type Entry = { path: string; name: string; directory: boolean };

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
		return app.editorAsset("editor-icons/" + (icon ?? "default_file") + ".svg");
	}
	const theme = folderTheme.get(entry.name.toLowerCase());
	const icon = entry.path === "." ? "default_root_folder" : theme ? "folder_type_" + theme : "default_folder";
	return app.editorAsset("editor-icons/" + icon + (expanded ? "_opened" : "") + ".svg");
}

function listEntries(directory: string): Entry[] {
	return Filesystem.list(directory, true).map(entry => {
		const directory = entry.endsWith("/");
		const path = directory ? entry.slice(0, -1) : entry;
		return { path, name: path.slice(path.lastIndexOf("/") + 1), directory };
	}).sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name));
}

function fileItem(entry: Entry, scenesOnly = false): TreeItem<Entry> {
	return {
		key: entry.path,
		label: entry.name,
		value: entry,
		children: entry.directory ? () => listEntries(entry.path)
			.filter(child => !scenesOnly || child.directory || child.name.toLowerCase().endsWith(".json"))
			.map(child => fileItem(child, scenesOnly)) : undefined,
	};
}

const resourceRoot = fileItem({ path: ".", name: "资源", directory: true });
const sceneRoot = fileItem(resourceRoot.value, true);

function ResourceTree(props: { scenesOnly?: boolean; file?: Entry; select: (file: Entry) => void }) {
	return <TreeView items={[props.scenesOnly ? sceneRoot : resourceRoot]}
		label={props.scenesOnly ? "场景文件" : "文件浏览器"}
		expandInitially={props.scenesOnly ? ["./scene", "scene"] : undefined}
		branchAction="expand" emptyBranch={props.scenesOnly ? "无场景文件" : "空文件夹"}
		selectedKey={props.file?.path} onSelect={item => props.select(item.value)}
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
					<ResourceTree scenesOnly file={file()} select={entry => batch(() => { setFile(entry); setFailed(false); })} />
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

export function FileTree(props: { openScene: (path: string) => boolean }) {
	const [file, setFile] = createSignal<Entry>();
	const [error, setError] = createSignal("");
	const scene = () => file()?.name.toLowerCase().endsWith(".json");

	return (
		<>
			<Show when={scene() && file()} fallback={<div />}>{entry => (
				<div class="row editor-toolbar">
					<button onClick={() => {
						const opened = props.openScene(entry().path);
						setError(opened ? "" : "无法打开场景文件");
					}}>打开场景</button>
					<span class="editor-tree-name">{entry().name}</span>
				</div>
			)}</Show>
			<Show when={error()} fallback={<div />}><span class="editor-error">{error()}</span></Show>
			<ResourceTree file={file()} select={entry => batch(() => { setFile(entry); setError(""); })} />
		</>
	);
}
