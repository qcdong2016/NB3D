import { batch, createSignal, Show } from "solid-js";
import { MenuOverlay } from "./menu";

import { projects } from "./project-store";
import { assetDirectories, type AssetEntry } from "./assets/database";

export type ProjectDialogKind = "create" | "open" | "settings" | "import" | "folder";

export const [project, setProject] = createSignal(projects.info());
export const [assets, setAssets] = createSignal<readonly AssetEntry[]>(projects.assetEntries());
export const [selectedAsset, selectAsset] = createSignal("");
export const [assetError, setAssetError] = createSignal("");
export const [flashingAssets, setFlashingAssets] = createSignal<ReadonlySet<string>>(new Set());

export function selectedAssetEntry() {
	return project() ? assets().find(entry => entry.path === selectedAsset()) : undefined;
}

export function updateProject() {
	const active = projects.info();
	const entries = projects.assetEntries();
	const selection = selectedAsset();
	batch(() => {
		if (active?.root !== project()?.root || (selection && !assetDirectories.some(root => root === selection) &&
			!entries.some(entry => entry.path === selection))) selectAsset("");
		setProject(active);
		setAssets(entries);
		setAssetError("");
	});
}

export function refreshAssets(paths?: readonly string[]) {
	const error = projects.refreshAssets(paths);
	if (error) setAssetError(error);
	else updateProject();
	return !error;
}

const labels = {
	create: "新建项目",
	open: "打开项目",
	settings: "项目设置",
	import: "导入资源",
	folder: "新建资源文件夹",
};

export function ProjectDialog(props: {
	kind: ProjectDialogKind;
	close: () => void;
	onSwitch?: () => void;
	initialPath?: string;
	initialFolder?: string;
}) {
	const [name, setName] = createSignal(props.kind === "settings" ? project()?.name ?? "" : "");
	const [path, setPath] = createSignal(props.initialPath ?? (props.kind === "folder" && props.initialFolder
		? props.initialFolder + "/" : ""));
	const [destination, setDestination] = createSignal(props.initialFolder ?? assetDirectories[0]);
	const [error, setError] = createSignal("");
	const needName = props.kind === "create" || props.kind === "settings";
	const pathLabel = props.kind === "import" ? "资源文件路径" : props.kind === "folder" ? "文件夹路径" : "项目路径";
	const placeholder = props.kind === "import" ? "PNG、BMP、OBJ、Slang、WAV 或 OGG 文件路径"
		: props.kind === "folder" ? "Assets/Textures"
		: props.kind === "open" ? "项目目录或 vibe.project.json" : "新项目目录";

	function submit() {
		const input = path().trim();
		let message = "";
		let imported = "";
		switch (props.kind) {
			case "create": message = projects.createProject(input, name().trim()); break;
			case "open": message = projects.openProject(input); break;
			case "settings": message = projects.renameProject(name().trim()); break;
			case "folder": message = projects.createAssetFolder(input); break;
			case "import": {
				const result = projects.importResource(input, destination().trim());
				message = result.error ?? "";
				imported = result.path ?? "";
				break;
			}
		}
		if (message) {
			setError(message);
			return;
		}
		updateProject();
		if (imported || props.kind === "folder") selectAsset(imported || input);
		if (props.kind === "create" || props.kind === "open") props.onSwitch?.();
		props.close();
	}

	return (
		<MenuOverlay dismiss={props.close} modal initialFocus={needName ? "project-name" : "project-path"}>
			<div class="scene-dialog-frame">
				<div class="scene-dialog project-dialog" role="dialog" aria-modal="true" aria-label={labels[props.kind]}>
					<div class="scene-dialog-title">{labels[props.kind]}</div>
					<Show when={needName}>
						<span>项目名称</span>
						<input id="project-name" aria-label="项目名称" value={name()} onInput={e => setName(e.target.value)} />
					</Show>
					<Show when={props.kind !== "settings"} fallback={<span class="project-path">{project()?.root}</span>}>
						<span>{pathLabel}</span>
						<Show when={props.initialPath} fallback={
							<input id="project-path" aria-label={pathLabel} placeholder={placeholder} value={path()}
								onInput={e => setPath(e.target.value)} />
						}>
							<span class="project-path">{path()}</span>
						</Show>
					</Show>
					<Show when={props.kind === "import"}>
						<span>目标文件夹</span>
						<input id="project-destination" aria-label="目标文件夹" value={destination()}
							onInput={e => setDestination(e.target.value)} />
					</Show>
					<Show when={error()}><span class="editor-error" role="alert">{error()}</span></Show>
					<div class="row scene-dialog-actions">
						<button id="project-confirm" class="primary-action"
							disabled={(needName && !name().trim()) || (props.kind !== "settings" && !path().trim())}
							onClick={submit}>{props.kind === "settings" ? "保存" : labels[props.kind]}</button>
						<button onClick={props.close}>取消</button>
					</div>
				</div>
			</div>
		</MenuOverlay>
	);
}
