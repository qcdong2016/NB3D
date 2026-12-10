import { createSignal, For, Show } from "solid-js";
import { errorMessage } from "../assets/database";
import { revealFile } from "../assets/reveal-file";
import { ProjectDialog } from "./dialog";
import { updateProject } from "./state";
import { projects } from "./store";

export function Dashboard(props: { enter: () => void }) {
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
						<span class="dashboard-title">项目</span>
						<span class="dashboard-subtitle">继续已有项目，或在所选文件夹下新建</span>
					</div>
					<div class="dashboard-actions">
						<button id="dashboard-import" onClick={() => {
							const root = Filesystem.chooseDirectory();
							if (root) open(root);
						}}>导入项目</button>
						<button id="dashboard-new" class="primary-action" onClick={() => {
							const root = Filesystem.chooseDirectory();
							if (!root) return;
							setPendingPath(root);
							setError("");
							setNaming(true);
						}}>新建</button>
					</div>
				</div>
				<Show when={error()}><span class="editor-error" role="alert">{error()}</span></Show>
				<div class="dashboard-list">
					<Show when={entries().length} fallback={
						<div class="dashboard-empty">
							<span class="dashboard-mark">{"\uF07B"}</span>
							<span>还没有项目</span>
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
									onClick={event => { event.stopPropagation(); openDirectory(entry.root); }}>打开目录</button>
								<button id={"dashboard-row-" + index() + "-remove"} title="从项目列表移除"
									onClick={event => { event.stopPropagation(); remove(entry.root); }}>移除</button>
								<button id={"dashboard-row-" + index() + "-open"} class="dashboard-open-action"
									onClick={event => { event.stopPropagation(); open(entry.root); }}>打开</button>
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
