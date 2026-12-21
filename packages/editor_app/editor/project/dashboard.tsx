import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { t } from "../i18n";
import { text } from "../text";
import { DashboardDetails } from "./dashboard-details";
import { DashboardList } from "./dashboard-list";
import { createDashboardState } from "./dashboard-state";
import { ProjectDialog } from "./dialog";

export function Dashboard(props: { enter: () => void; openSettings: () => void }) {
	const state = createDashboardState(() => props.enter());
	const [dialog, setDialog] = createSignal<"create" | "open">();
	const [compact, setCompact] = createSignal(false);
	const document = globalThis.__nb3dUI.document;

	onMount(() => {
		const updateLayout = () => setCompact(document.body.getBoundingClientRect().width < 740);
		updateLayout();
		document.body.addEventListener("resize", updateLayout);
		onCleanup(() => document.body.removeEventListener("resize", updateLayout));
	});

	function closeDialog() {
		const trigger = dialog() === "create" ? "dashboard-new" : "dashboard-import";
		setDialog(undefined);
		document.getElementById(trigger)?.focus();
	}

	return (
		<div class={compact() ? "dashboard compact" : "dashboard"}>
			<div class="dashboard-panel">
				<div class="dashboard-header">
					<div class="dashboard-brand">
						<span class="dashboard-emblem dashboard-icon" aria-hidden="true">{"\uF1B2"}</span>
						<div class="dashboard-heading">
							<span class="dashboard-wordmark">NB3D</span>
							<span class="dashboard-title">{t(text.projects)}</span>
						</div>
					</div>
					<div class="dashboard-actions">
						<button id="dashboard-new" class="primary-action" onClick={() => setDialog("create")}>{t(text.newProject)}</button>
						<button id="dashboard-import" onClick={() => setDialog("open")}>{t(text.importProject)}</button>
						<button id="dashboard-settings" class="dashboard-settings dashboard-icon" aria-label={t(text.editorSettings)}
							title={t(text.editorSettings)} aria-haspopup="dialog" onClick={props.openSettings}>{"\uF013"}</button>
					</div>
				</div>

				<div class="dashboard-content">
					<DashboardList state={state} />
					<DashboardDetails entry={state.selected()} open={state.open} toggleFavorite={state.toggleFavorite}
						showFolder={state.showFolder} remove={state.remove} />
				</div>
				<div class="dashboard-footer">
					<span class="dashboard-muted">{t(text.dashboardProjectCount, { shown: state.visible().length, total: state.total() })}</span>
					<Show when={state.unavailableCount() > 0}>
						<button id="dashboard-remove-unavailable" class="dashboard-remove" onClick={state.removeUnavailable}>
							{t(text.removeUnavailableProjects, { count: state.unavailableCount() })}
						</button>
					</Show>
				</div>
				<Show when={state.error()}><span class="editor-error" role="alert">{state.error()}</span></Show>
			</div>
			<Show when={dialog()} keyed>{kind =>
				<ProjectDialog kind={kind} close={closeDialog} onSwitch={props.enter} />
			}</Show>
		</div>
	);
}
