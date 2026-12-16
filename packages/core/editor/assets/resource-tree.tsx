import { t } from "../i18n";
import { text } from "../text";
import { createMemo } from "solid-js";
import { assets, flashingAssets, project } from "../project/state";
import { projects } from "../project/store";
import { editorAsset } from "../runtime/paths";
import type { PointerEvent } from "../runtime/vibe-ui";
import { documentSuffix, isDocumentPath } from "../scene/scene-document";
import { TreeView, type TreeItem, type TreeRevealRequest } from "../ui/tree-view";
import { assetDirectories, type AssetEntry } from "./database";
import { DragData } from "../ui/drag";
import { assetDragFormat } from "./drag";
import { modelSubassetKey, modelSubassetName, type IndexedModelSubasset } from "./model-info";
import { parentPath } from "./files";

export type ResourceTreeEntry = { path: string; name: string; directory: boolean; asset?: AssetEntry; subasset?: IndexedModelSubasset };

const fileIcons: Record<string, string> = {
	audio: "mp3 ogg wav flac m4a",
	binary: "bin dat glb",
	config: "ini cfg conf toml",
	csv: "csv tsv",
	font: "ttf otf ttc woff woff2",
	image: "png jpg jpeg gif bmp tga webp svg ico dds",
	json: "json jsonc prefab material gltf",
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

function iconPath(entry: ResourceTreeEntry, expanded: boolean) {
	if (!entry.directory) {
		const ext = entry.name.slice(entry.name.lastIndexOf(".") + 1).toLowerCase();
		const icon = entry.name.includes(".") ? iconByExtension.get(ext) : undefined;
		return editorAsset("editor-icons/" + (icon ?? "default_file") + ".svg");
	}
	const theme = folderTheme.get(entry.name.toLowerCase());
	const icon = (entry.path === "." || assetDirectories.some(root => root === entry.path)) ? "default_root_folder" : theme ? "folder_type_" + theme : "default_folder";
	return editorAsset("editor-icons/" + icon + (expanded ? "_opened" : "") + ".svg");
}

function listEntries(directory: string): ResourceTreeEntry[] {
	return Filesystem.list(directory, true).map(entry => {
		const directory = entry.endsWith("/");
		const path = directory ? entry.slice(0, -1) : entry;
		return { path, name: path.slice(path.lastIndexOf("/") + 1), directory };
	}).sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name));
}

function fileItem(entry: ResourceTreeEntry, list: (path: string) => ResourceTreeEntry[],
	filter: (entry: ResourceTreeEntry) => boolean, showSubassets: boolean): TreeItem<ResourceTreeEntry> {
	const subassets = showSubassets ? entry.asset?.subassets : undefined;
	const children = entry.directory ? () => list(entry.path)
		.filter(child => child.directory || filter(child))
		.map(child => fileItem(child, list, filter, showSubassets))
		: subassets?.length ? () => subassets.map(subasset => {
			const name = modelSubassetName(subasset);
			return { key: modelSubassetKey(subasset), label: name, value: { ...entry, name, subasset } };
		}) : undefined;
	return {
		key: entry.path,
		label: entry.name,
		value: entry,
		children,
	};
}

export function ResourceTree(props: {
	scenesOnly?: boolean;
	saveLocation?: { key: string };
	saveSuffix?: string;
	expandSelection?: { key: string };
	revealRequest?: TreeRevealRequest;
	flashRefresh?: boolean;
	selected?: string;
	select: (file: ResourceTreeEntry) => void;
	open?: (file: ResourceTreeEntry) => void;
	contextMenu?: (file: ResourceTreeEntry, event: PointerEvent) => void;
	backgroundMenu?: (event: PointerEvent) => void;
	move?: (source: string, folder: string) => boolean;
}) {
	const saving = Boolean(props.saveLocation);
	const filter = (file: ResourceTreeEntry) => {
		if (saving) return file.path.toLowerCase().endsWith(props.saveSuffix ?? documentSuffix);
		return !props.scenesOnly || (isDocumentPath(file.path) && (!project() || projects.documentKind(file.path) === "scene"));
	};
	const items = createMemo(() => {
		const managed = project();
		if (!managed) return [fileItem({ path: ".", name: t(text.assets), directory: true }, listEntries, filter, false)];
		const byParent = new Map<string, ResourceTreeEntry[]>();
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
			path => byParent.get(path) ?? [], filter, !saving && !props.scenesOnly));
	});
	return <TreeView items={items()}
		label={saving ? t(text.saveDestination) : props.scenesOnly ? t(text.sceneFiles) : t(text.assetBrowser)}
		expandInitially={props.scenesOnly ? ["./scene", "scene", "Assets/Scenes"] : undefined}
		expandRequest={props.saveLocation ?? props.expandSelection}
		revealRequest={props.revealRequest}
		emptyBranch={props.scenesOnly ? t(text.noSceneFiles) : t(text.emptyFolder)}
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
		onContextMenu={props.contextMenu ? (item, event) => { if (!item.value.subasset) props.contextMenu?.(item.value, event); } : undefined}
		onBackgroundContextMenu={props.backgroundMenu}
		drag={!props.scenesOnly && !saving && project() ? {
			actions: ["move", "link"],
			data: item => {
				const { asset, subasset } = item.value;
				if (asset && subasset) return new DragData().set(assetDragFormat, { ...asset, subasset });
				if (!(props.move && item.key.startsWith(assetDirectories[0] + "/")) && !asset?.imported && !asset?.material)
					return;
				const data = new DragData();
				return asset ? data.set(assetDragFormat, asset) : data;
			},
			reorder: props.move ? {
				insideOnly: true,
				canDrop: (source, target) => !source.value.subasset && target.value.directory && canMove(source.key, target.key),
				drop: (source, target) => props.move!(source.key, target.key),
			} : undefined,
		} : undefined}
		renderIcon={(item, expanded) => {
			const kind = item.value.subasset?.kind;
			const icons = { prefab: "\uF1B3", skeleton: "\uF5D7", mesh: "\uF1B2", material: "\uF53F", texture: "\uF03E", clip: "\uF008" };
			return kind ? <span class="editor-tree-icon editor-node-icon" aria-hidden="true">{icons[kind]}</span>
				: <img class="editor-tree-icon" src={iconPath(item.value, expanded)} alt="" />;
		}} />;
}

export function canMove(source: string, folder: string) {
	const [root] = assetDirectories;
	return source.startsWith(root + "/") && (folder === root || folder.startsWith(root + "/")) &&
		folder !== parentPath(source) && folder !== source && !folder.startsWith(source + "/");
}
