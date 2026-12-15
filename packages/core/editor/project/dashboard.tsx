import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { t } from "../i18n";
import { DashboardDetails } from "./dashboard-details";
import { DashboardList } from "./dashboard-list";
import { createDashboardState } from "./dashboard-state";
import { ProjectDialog } from "./dialog";

export function Dashboard(props: { enter: () => void; openSettings: () => void }) {
	const state = createDashboardState(() => props.enter());
	const [dialog, setDialog] = createSignal<"create" | "open">();
	const [compact, setCompact] = createSignal(false);
	const document = globalThis.__vibeUI.document;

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
							<span class="dashboard-wordmark">Vibe</span>
							<span class="dashboard-title">{t("projects")}</span>
						</div>
					</div>
					<div class="dashboard-actions">
						<button id="dashboard-new" class="primary-action" onClick={() => setDialog("create")}>{t("newProject")}</button>
						<button id="dashboard-import" onClick={() => setDialog("open")}>{t("importProject")}</button>
						<button id="dashboard-settings" class="dashboard-settings dashboard-icon" aria-label={t("editorSettings")}
							title={t("editorSettings")} aria-haspopup="dialog" onClick={props.openSettings}>{"\uF013"}</button>
					</div>
				</div>

				<div class="dashboard-content">
					<DashboardList state={state} />
					<DashboardDetails entry={state.selected()} open={state.open} toggleFavorite={state.toggleFavorite}
						showFolder={state.showFolder} remove={state.remove} />
				</div>
				<span class="dashboard-footer">{t("dashboardProjectCount", { shown: state.visible().length, total: state.total() })}</span>
				<Show when={state.error()}><span class="editor-error" role="alert">{state.error()}</span></Show>
			</div>
			<Show when={dialog()} keyed>{kind =>
				<ProjectDialog kind={kind} close={closeDialog} onSwitch={props.enter} />
			}</Show>
		</div>
	);
}
