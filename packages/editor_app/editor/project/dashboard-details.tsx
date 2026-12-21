import { Show } from "solid-js";
import { t } from "../i18n";
import { text } from "../text";
import type { DashboardProject } from "./dashboard-state";

export function DashboardDetails(props: {
	entry: DashboardProject | undefined;
	open: (root: string) => void;
	toggleFavorite: (entry: DashboardProject) => void;
	showFolder: (root: string) => Promise<void>;
	remove: (root: string) => void;
}) {
	return (
		<div class="dashboard-details">
			<Show when={props.entry} fallback={<div class="dashboard-details-empty">
				<span class="dashboard-muted">{t(text.noProjectSelected)}</span>
			</div>}>{entry => <>
				<div class="dashboard-details-heading">
					<span class="dashboard-mark dashboard-icon" aria-hidden="true">{"\uF07B"}</span>
					<button id="dashboard-favorite"
						class={entry().favorite ? "dashboard-favorite dashboard-icon on" : "dashboard-favorite dashboard-icon"}
						aria-pressed={entry().favorite ? "true" : "false"}
						aria-label={t(entry().favorite ? text.unfavoriteProject : text.favoriteProject)}
						title={t(entry().favorite ? text.unfavoriteProject : text.favoriteProject)}
						onClick={() => props.toggleFavorite(entry())}>
						{"\uF005"}
					</button>
				</div>
				<span class="dashboard-details-name" title={entry().name}>{entry().name}</span>
				<span class="dashboard-details-path" title={entry().root}>{entry().root}</span>
				<Show when={!entry().available}>
					<span class="dashboard-warning">{t(entry().folderExists ? text.invalidProjectConfiguration : text.missingProjectFolder)}</span>
				</Show>
				<div class="dashboard-details-actions">
					<button id="dashboard-open" class="primary-action" disabled={!entry().available}
						onClick={() => props.open(entry().root)}>{t(text.openProject)}</button>
					<button id="dashboard-folder" disabled={!entry().folderExists}
						onClick={() => void props.showFolder(entry().root)}>{t(text.showFolder)}</button>
					<button id="dashboard-remove" class="dashboard-remove"
						onClick={() => props.remove(entry().root)}>{t(text.removeFromRecentProjects)}</button>
				</div>
			</>}</Show>
		</div>
	);
}
