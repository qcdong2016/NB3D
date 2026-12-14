import { t } from "../i18n";
import { createSignal, For, Show } from "solid-js";
import { errorMessage } from "../assets/database";
import { revealFile } from "../assets/reveal-file";
import { ProjectDialog } from "./dialog";
import { updateProject } from "./state";
import { projects } from "./store";

export function Dashboard(props: { enter: () => void; openSettings: () => void }) {
	const [entries, setEntries] = createSignal(projects.list());
	const [pendingPath, setPendingPath] = createSignal("");
	const [naming, setNaming] = createSignal(false);
	const [hover, setHover] = createSignal("");
	const [error, setError] = createSignal("");
	const refresh = () => setEntries(projects.list());
	let last = { root: "", time: 0 };
	const open = (root: string) => {
		const message = projects.openProject(root);
		if (message) {
			setError(message);
			refresh();
			return;
		}
		updateProject();
		props.enter();
	};
	const activate = (root: string) => {
		const now = Date.now();
		if (last.root === root && now - last.time < 400) {
			last = { root: "", time: 0 };
			open(root);
			return;
		}
		last = { root, time: now };
	};
	const openDirectory = (root: string) => {
		setError("");
		void revealFile(root, true).catch(error => setError(errorMessage(error)));
	};
	const remove = (root: string) => {
		setError(projects.forget(root));
		last = { root: "", time: 0 };
		setHover("");
		refresh();
	};

	return (
		<div class="dashboard" onPointerMove={event => {
			const id = (event.target as { id?: string }).id ?? "";
			setHover(/^dashboard-row-(\d+)(?:-|$)/.exec(id)?.[1] ?? "");
		}}>
			<div class="dashboard-panel">
				<div class="dashboard-header">
					<div class="dashboard-heading">
						<span class="dashboard-kicker">VIBE</span>
						<span class="dashboard-title">{t("projects")}</span>
						<span class="dashboard-subtitle">{t("projectsSubtitle")}</span>
					</div>
					<div class="dashboard-actions">
						<button id="dashboard-import" onClick={() => {
							const root = Filesystem.chooseDirectory();
							if (root) open(root);
						}}>{t("importProject")}</button>
						<button id="dashboard-new" class="primary-action" onClick={() => {
							const root = Filesystem.chooseDirectory();
							if (!root) return;
							setPendingPath(root);
							setError("");
							setNaming(true);
						}}>{t("new")}</button>
						<button id="dashboard-settings" class="dashboard-settings"
							aria-label={t("editorSettings")} title={t("editorSettings")} aria-haspopup="dialog"
							onClick={props.openSettings}>{"\uF013"}</button>
					</div>
				</div>
				<Show when={error()}><span class="editor-error" role="alert">{error()}</span></Show>
				<div class="dashboard-list">
					<Show when={entries().length} fallback={
						<div class="dashboard-empty">
							<span class="dashboard-mark">{"\uF07B"}</span>
							<span>{t("noProjectsYet")}</span>
						</div>
					}>
						<For each={entries()}>{(entry, index) => (
							<div id={"dashboard-row-" + index()}
								class={hover() === String(index()) ? "dashboard-row dashboard-row-hot" : "dashboard-row"}
								onClick={() => activate(entry.root)}>
								<span class={entry.missing ? "dashboard-mark dashboard-mark-missing" : "dashboard-mark"}>{"\uF07B"}</span>
								<div class="dashboard-project">
									<span class={entry.missing ? "dashboard-name dashboard-missing" : "dashboard-name"}>{entry.name}</span>
									<span class="dashboard-path">{entry.root}</span>
								</div>
							<div class="dashboard-row-actions">
								<button id={"dashboard-row-" + index() + "-directory"}
									onClick={event => { event.stopPropagation(); openDirectory(entry.root); }}>{t("showFolder")}</button>
								<button id={"dashboard-row-" + index() + "-remove"} title={t("removeFromRecentProjects")}
									onClick={event => { event.stopPropagation(); remove(entry.root); }}>{t("remove")}</button>
								<button id={"dashboard-row-" + index() + "-open"} class="dashboard-open-action"
									onClick={event => { event.stopPropagation(); open(entry.root); }}>{t("open")}</button>
							</div>
							</div>
						)}</For>
					</Show>
				</div>
			</div>
			<Show when={naming()}>
				<ProjectDialog kind="create" initialPath={pendingPath()} close={() => setNaming(false)}
					onSwitch={() => props.enter()} />
			</Show>
		</div>
	);
}
