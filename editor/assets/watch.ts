import { lstatSync, watch, type FSWatcher } from "node:fs";
import { clearTimeout, setTimeout } from "node:timers";
import { scriptConfigFiles } from "../scripts/project";
import { assetDirectories } from "./database";

const quietTime = 180;
const maxDelay = 900;
const maxFileBatch = 5;

export function watchAssets(root: string, refresh: (paths?: readonly string[]) => void, report: (error: unknown) => void,
	metadataChanged: (path: string) => boolean) {
	const [directory] = assetDirectories;
	const assets = root + "/" + directory;
	const configStamp = () => scriptConfigFiles.map(file => {
		const stat = lstatSync(root + "/" + file, { throwIfNoEntry: false });
		return stat && [stat.ino, stat.mtimeMs, stat.size].join(":");
	}).join("/");
	let lastConfig: string | undefined;
	let folder: FSWatcher | undefined;
	let parent: FSWatcher | undefined;
	let identity: string | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let deadline = 0;
	let settling = false;
	let closed = false;
	const changed = new Set<string>();
	let fullScan = false;

	function leave() {
		if (timer !== undefined) clearTimeout(timer);
		timer = undefined;
		settling = false;
	}

	function cancelPending() {
		leave();
		changed.clear();
		fullScan = false;
	}

	function settle() {
		if (timer !== undefined) clearTimeout(timer);
		timer = setTimeout(() => {
			settling = false;
			timer = undefined;
			if (!fullScan && !changed.size) return;
			const paths = fullScan ? undefined : [...changed];
			cancelPending();
			refresh(paths);
		}, Math.max(0, Math.min(quietTime, deadline - Date.now())));
	}

	function record(path?: string) {
		if (path && !fullScan) changed.add(path);
		if (!path || changed.size > maxFileBatch) {
			fullScan = true;
			changed.clear();
		}
		if (settling) settle();
	}

	function checkScriptConfig() {
		try {
			const next = configStamp();
			if (next !== lastConfig) {
				lastConfig = next;
				record();
			}
		} catch (error) {
			report(error);
		}
	}

	function watchFolder() {
		const stat = lstatSync(assets, { throwIfNoEntry: false });
		const next = stat?.isDirectory() ? stat.dev + ":" + stat.ino : undefined;
		if (next === identity && (folder || next === undefined)) return false;
		folder?.close();
		folder = undefined;
		identity = next;
		if (next === undefined) return true;

		const watcher = watch(assets, { recursive: true, persistent: false }, (_event, filename) => {
			if (closed || folder !== watcher) return;
			const path = filename?.replaceAll("\\", "/");
			if (path?.split("/").some(part => part.startsWith(".")) || /\.tmp-[a-f0-9]{32}$/.test(path ?? ""))
				return;
			let relative = path ? directory + "/" + path : undefined;
			if (relative?.endsWith(".meta")) {
				relative = relative.slice(0, -5);
				if (!metadataChanged(relative)) return;
			}
			// One scan of the final tree also handles changes to children whose parent was removed.
			record(relative);
		});
		folder = watcher;
		watcher.on("error", error => {
			if (closed || folder !== watcher) return;
			folder = undefined;
			watcher.close();
			report(error);
		});
		return true;
	}

	function updateFolder() {
		try {
			if (watchFolder()) record();
		} catch (error) {
			report(error);
		}
	}

	try {
		lastConfig = configStamp();
		parent = watch(root, { recursive: false, persistent: false }, (event, filename) => {
			if (closed) return;
			if (!filename || scriptConfigFiles.includes(filename)) checkScriptConfig();
			if (!filename || (event === "rename" && filename === directory)) updateFolder();
		});
		parent.on("error", error => { if (!closed) report(error); });
		watchFolder();
	} catch (error) {
		report(error);
	}

	return {
		enter() {
			checkScriptConfig();
			settling = true;
			deadline = Date.now() + maxDelay;
			// Include filesystem notifications delivered just after the window gains focus.
			settle();
		},
		leave,
		cancelPending,
		close() {
			closed = true;
			cancelPending();
			parent?.close();
			folder?.close();
		},
	};
}
