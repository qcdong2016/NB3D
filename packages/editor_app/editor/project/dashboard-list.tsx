import { For, Show } from "solid-js";
import { t } from "../i18n";
import { text } from "../text";
import type { Element, KeyEvent } from "../runtime/vibe-ui";
import { Dropdown } from "../ui/dropdown";
import type { DashboardSort, DashboardState } from "./dashboard-state";

export function DashboardList(props: { state: DashboardState }) {
	const { total, query, setQuery, sort, setSort, favoritesOnly, setFavoritesOnly,
		clearFilters, visible, selected, select, open } = props.state;
	let search!: Element;
	let list!: Element;

	function openSelected() {
		const entry = selected();
		if (entry?.available) open(entry.root);
	}

	function focusRow(index: number) {
		const entry = visible()[index];
		const row = globalThis.__vibeUI.document.getElementById("dashboard-row-" + index);
		if (!entry || !row) return;
		select(entry.root);
		row.focus();
		const bounds = row.getBoundingClientRect();
		const clip = list.getBoundingClientRect();
		list.scrollTop += Math.max(0, bounds.bottom - clip.bottom) + Math.min(0, bounds.top - clip.top);
	}

	function navigate(event: KeyEvent, index: number) {
		let next: number;
		switch (event.key) {
			case "ArrowDown": next = Math.min(index + 1, visible().length - 1); break;
			case "ArrowUp":
				if (index <= 0) {
					event.preventDefault();
					search.focus();
					return;
				}
				next = index - 1;
				break;
			case "Home": next = 0; break;
			case "End": next = visible().length - 1; break;
			default: return;
		}
		event.preventDefault();
		focusRow(next);
	}

	return (
		<div class="dashboard-library">
			<div class="dashboard-toolbar">
				<div class="dashboard-search">
					<span class="dashboard-icon" aria-hidden="true">{"\uF002"}</span>
					<input id="dashboard-search" aria-label={t(text.filterProjects)} placeholder={t(text.filterProjects)}
						ref={(element: Element) => { search = element; }} value={query()}
						onInput={event => setQuery(event.target.value)}
						onChange={openSelected} onKeyDown={(event: KeyEvent) => {
							if (event.key === "ArrowDown") navigate(event, -1);
							if (event.key === "Escape" && query()) {
								event.preventDefault();
								setQuery("");
							}
						}} />
					<Show when={query()}>
						<button class="dashboard-clear dashboard-icon" title={t(text.clearProjectSearch)}
							aria-label={t(text.clearProjectSearch)} onClick={() => { setQuery(""); search.focus(); }}>{"\uF00D"}</button>
					</Show>
				</div>
				<button id="dashboard-favorites" class={favoritesOnly() ? "dashboard-filter on" : "dashboard-filter"}
					aria-pressed={favoritesOnly() ? "true" : "false"}
					onClick={() => setFavoritesOnly(!favoritesOnly())}>{t(text.favoriteProjects)}</button>
				<Dropdown<DashboardSort> label={t(text.sortProjects)} value={sort()} onChange={setSort} options={[
					{ value: "recent", label: t(text.sortRecentProjects) },
					{ value: "name", label: t(text.sortProjectName) },
					{ value: "path", label: t(text.sortProjectPath) },
				]} />
			</div>
			<div class="dashboard-list" ref={(element: Element) => { list = element; }}>
				<Show when={visible().length} fallback={
					<div class="dashboard-empty">
						<span class="dashboard-mark dashboard-icon" aria-hidden="true">{total() ? "\uF002" : "\uF07B"}</span>
						<span class="dashboard-empty-title">{t(!total() ? text.noProjectsYet :
							favoritesOnly() && !query().trim() ? text.noFavoriteProjects : text.noMatchingProjects)}</span>
						<Show when={!total()} fallback={
							<button onClick={() => { clearFilters(); search.focus(); }}>
								{t(text.clearProjectFilters)}
							</button>
						}>
							<span class="dashboard-muted">{t(text.dashboardEmptyHint)}</span>
						</Show>
					</div>
				}>
					<For each={visible()}>{(entry, index) => (
						<button id={"dashboard-row-" + index()} class={selected()?.root === entry.root
							? "dashboard-row on" : "dashboard-row"} aria-pressed={selected()?.root === entry.root ? "true" : "false"}
							onClick={() => select(entry.root)} onDblClick={() => { if (entry.available) open(entry.root); }}
							onKeyDown={(event: KeyEvent) => {
								if (event.key === "Enter") {
									event.preventDefault();
									select(entry.root);
									if (entry.available) open(entry.root);
								} else navigate(event, index());
							}}>
							<span class="dashboard-mark dashboard-icon" aria-hidden="true">{"\uF07B"}</span>
							<div class="dashboard-project">
								<span class="dashboard-name">{entry.name}</span>
								<span class="dashboard-path" title={entry.root}>{entry.root}</span>
							</div>
							<Show when={!entry.available}>
								<span class="dashboard-warning">{t(text.projectUnavailable)}</span>
							</Show>
							<Show when={entry.favorite}>
								<span class="dashboard-star dashboard-icon" title={t(text.favoriteProjects)}>{"\uF005"}</span>
							</Show>
						</button>
					)}</For>
				</Show>
			</div>
		</div>
	);
}
