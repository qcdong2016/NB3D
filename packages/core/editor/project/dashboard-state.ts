import { createMemo, createSignal } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { errorMessage } from "../assets/database";
import { revealFile } from "../assets/reveal-file";
import { locale } from "../i18n";
import { updateProject } from "./state";
import { projects } from "./store";

export type DashboardSort = "recent" | "name" | "path";
export type DashboardProject = ReturnType<typeof projects.list>[number];
export type DashboardState = ReturnType<typeof createDashboardState>;

export function createDashboardState(enter: () => void) {
	const [entries, setEntries] = createStore(projects.list());
	const [query, setQuery] = createSignal("");
	const [sort, setSort] = createSignal<DashboardSort>("recent");
	const [favoritesOnly, setFavoritesOnly] = createSignal(false);
	const [selectedRoot, select] = createSignal("");
	const [error, setError] = createSignal("");

	const refresh = () => setEntries(reconcile(projects.list(), { key: "root" }));
	const collator = createMemo(() => new Intl.Collator(locale(), { numeric: true, sensitivity: "base" }));
	const visible = createMemo(() => {
		const language = locale();
		const term = query().trim().toLocaleLowerCase(language);
		const order = sort();
		return entries.filter(entry => (!favoritesOnly() || entry.favorite) &&
			(entry.name.toLocaleLowerCase(language).includes(term) || entry.root.toLocaleLowerCase(language).includes(term)))
			.sort((a, b) => {
				const favoriteOrder = Number(b.favorite) - Number(a.favorite);
				if (favoriteOrder || order === "recent") return favoriteOrder;
				return order === "name" ? collator().compare(a.name, b.name) : collator().compare(a.root, b.root);
			});
	});
	const selected = createMemo<DashboardProject | undefined>(() =>
		visible().find(entry => entry.root === selectedRoot()) ?? visible()[0]);

	function open(root: string) {
		const message = projects.openProject(root);
		if (message) {
			setError(message);
			refresh();
			return;
		}
		updateProject();
		enter();
	}

	function toggleFavorite(entry: DashboardProject) {
		setError(projects.setFavorite(entry.root, !entry.favorite));
		refresh();
	}

	async function showFolder(root: string) {
		setError("");
		try {
			await revealFile(root, true);
		} catch (error) {
			setError(errorMessage(error));
		}
	}

	function remove(root: string) {
		setError(projects.forget(root));
		refresh();
	}

	return {
		unavailableCount: createMemo(() => entries.filter(entry => !entry.available).length),
		removeUnavailable() {
			setError(projects.forgetUnavailable());
			refresh();
		},
		total: () => entries.length, query, setQuery, sort, setSort, favoritesOnly, setFavoritesOnly,
		clearFilters() { setQuery(""); setFavoritesOnly(false); },
		visible, selected, select, error, open, toggleFavorite, showFolder, remove,
	};
}
