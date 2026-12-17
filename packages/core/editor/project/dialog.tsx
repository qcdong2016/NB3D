import { t } from "../i18n";
import { text } from "../text";
import { createSignal, Show } from "solid-js";
import { assetDirectories } from "../assets/database";
import { MenuOverlay } from "../menu";
import { project, selectAsset, updateProject } from "./state";
import { projects } from "./store";

export type ProjectDialogKind = "create" | "open" | "settings" | "import" | "folder";

const labels = {
	create: text.newProject,
	open: text.openProject,
	settings: text.projectSettings,
	import: text.importAssets,
	folder: text.newAssetFolder,
} as const;

export function ProjectDialog(props: {
	kind: ProjectDialogKind;
	close: () => void;
	onSwitch?: () => void;
	initialFolder?: string;
}) {
	const [name, setName] = createSignal(props.kind === "settings" ? project()?.name ?? "" : "");
	const [path, setPath] = createSignal(props.kind === "folder" && props.initialFolder ? props.initialFolder + "/" : "");
	const [destination, setDestination] = createSignal(props.initialFolder ?? assetDirectories[0]);
	const [template, setTemplate] = createSignal<"blank" | "example">("blank");
	const [error, setError] = createSignal("");
	const needName = props.kind === "create" || props.kind === "settings";
	const browseProject = props.kind === "create" || props.kind === "open";
	const canSubmit = () => (!needName || !!name().trim()) && (props.kind === "settings" || !!path().trim());
	const submitProject = () => { if (browseProject && canSubmit()) submit(); };
	const pathLabel = () => props.kind === "import" ? t(text.assetFilePath) : props.kind === "folder" ? t(text.folderPath) :
		props.kind === "create" ? t(text.parentFolder) : t(text.projectPath);
	const placeholder = () => props.kind === "import" ? t(text.assetFilePathHint)
		: props.kind === "folder" ? "Assets/Textures"
		: props.kind === "open" ? t(text.projectFolderOrVibeProjectJson) : t(text.parentFolderHint);

	function submit() {
		const input = path().trim();
		let message = "";
		let imported = "";
		switch (props.kind) {
			case "create": message = projects.createProject(input, name().trim(), template()); break;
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
				<div class="scene-dialog project-dialog" role="dialog" aria-modal="true" aria-label={t(labels[props.kind])}>
					<div class="scene-dialog-title">{t(labels[props.kind])}</div>
					<Show when={needName}>
						<span>{t(text.projectName)}</span>
						<input id="project-name" aria-label={t(text.projectName)} value={name()}
							onInput={e => setName(e.target.value)} onChange={submitProject} />
					</Show>
					<Show when={props.kind === "create"}>
						<label for="project-template">{t(text.projectTemplate)}</label>
						<select id="project-template" aria-label={t(text.projectTemplate)} value={template()}
							onChange={event => setTemplate(event.currentTarget.value as "blank" | "example")}>
							<option value="blank">{t(text.blankProject)}</option>
							<option value="example">{t(text.exampleProject)}</option>
						</select>
					</Show>
					<Show when={props.kind !== "settings"} fallback={<span class="project-path">{project()?.root}</span>}>
						<span>{pathLabel()}</span>
						<div class="project-path-field">
							<input id="project-path" aria-label={pathLabel()} placeholder={placeholder()} value={path()}
								onInput={e => setPath(e.target.value)} onChange={submitProject} />
							<Show when={browseProject}>
								<button id="project-browse" onClick={() => {
									const folder = Filesystem.chooseDirectory();
									if (folder) {
										setPath(folder);
										setError("");
									}
								}}>{t(text.browseProjectFolder)}</button>
							</Show>
						</div>
					</Show>
					<Show when={props.kind === "create" && path().trim() && name().trim()}>
						<span>{t(text.projectFolder)}</span>
						<span id="project-folder-preview" class="project-path">{path().trim().replace(/[\\/]+$/, "") + "/" + name().trim()}</span>
					</Show>
					<Show when={props.kind === "import"}>
						<span>{t(text.destinationFolder)}</span>
						<input id="project-destination" aria-label={t(text.destinationFolder)} value={destination()}
							onInput={e => setDestination(e.target.value)} />
					</Show>
					<Show when={error()}><span class="editor-error" role="alert">{error()}</span></Show>
					<div class="row scene-dialog-actions">
						<button id="project-confirm" class="primary-action"
							disabled={!canSubmit()}
							onClick={submit}>{props.kind === "settings" ? t(text.save) : t(labels[props.kind])}</button>
						<button onClick={props.close}>{t(text.cancel)}</button>
					</div>
				</div>
			</div>
		</MenuOverlay>
	);
}
