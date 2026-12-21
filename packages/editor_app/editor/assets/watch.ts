import { lstatSync, readdirSync, watch, type BigIntStats, type FSWatcher } from "node:fs";
import { clearTimeout, setTimeout } from "node:timers";
import { scriptConfigFiles } from "../scripts/project";
import { assetDirectories } from "./database";

const quietTime = 180;
const maxDelay = 900;
const maxFileBatch = 5;
const ignoredPath = (path: string) =>
	path.split("/").some(part => part.startsWith(".")) || /\.tmp-[a-f0-9]{32}$/.test(path);

function fileStamp(stat: BigIntStats | undefined) {
	if (stat?.isDirectory()) return `d:${stat.dev}:${stat.ino}`;
	// Opening a file for reading can update atime without changing its contents.
	if (stat?.isFile()) return `f:${stat.dev}:${stat.ino}:${stat.mtimeNs}:${stat.size}`;
}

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
	const stamps = new Map<string, string>();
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

	function observe(path: string, next: string | undefined, notify: boolean) {
		if (next === stamps.get(path)) return;
		if (next === undefined) stamps.delete(path);
		else stamps.set(path, next);
		if (!notify || path === directory) return;
		if (path.endsWith(".meta")) {
			path = path.slice(0, -5);
			if (!metadataChanged(path)) return;
		}
		record(path);
	}

	function statPath(path: string) {
		return lstatSync(root + "/" + path, { bigint: true, throwIfNoEntry: false });
	}

	function scan(path: string, notify: boolean) {
		const found = new Map<string, string>();
		const pending = [path];
		for (const item of pending) {
			const stat = statPath(item);
			const stamp = fileStamp(stat);
			if (!stamp) continue;
			found.set(item, stamp);
			if (stat?.isDirectory()) {
				try {
					for (const name of readdirSync(root + "/" + item)) {
						const child = item + "/" + name;
						if (!ignoredPath(child)) pending.push(child);
					}
				} catch (error) {
					if ((error as { code?: string }).code !== "ENOENT") throw error;
				}
			}
		}
		const prefix = path + "/";
		for (const previous of stamps.keys()) {
			if ((previous === path || previous.startsWith(prefix)) && !found.has(previous))
				observe(previous, undefined, notify);
		}
		for (const [item, stamp] of found) observe(item, stamp, notify);
	}

	function changedPath(filename: string | null) {
		const name = filename?.replaceAll("\\", "/");
		const path = !name || name === "." ? directory : directory + "/" + name;
		if (ignoredPath(path)) return;
		const stat = statPath(path);
		if (stat?.isDirectory() || stamps.get(path)?.startsWith("d:")) scan(path, true);
		else observe(path, fileStamp(stat), true);
	}

	function watchFolder() {
		const stat = lstatSync(assets, { throwIfNoEntry: false });
		const next = stat?.isDirectory() ? stat.dev + ":" + stat.ino : undefined;
		if (next === identity && (folder || next === undefined)) return false;
		folder?.close();
		folder = undefined;
		identity = next;
		stamps.clear();
		if (next === undefined) return true;

		const watcher = watch(assets, { recursive: true, persistent: false }, (_event, filename) => {
			if (closed || folder !== watcher) return;
			try {
				changedPath(filename);
			} catch (error) {
				report(error);
			}
		});
		folder = watcher;
		watcher.on("error", error => {
			if (closed || folder !== watcher) return;
			folder = undefined;
			watcher.close();
			report(error);
		});
		scan(directory, false);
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
