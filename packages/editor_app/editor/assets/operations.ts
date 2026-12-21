import { t } from "../i18n";
import { text } from "../text";
import { cpSync, lstatSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { assetDirectories, internalAssetPath } from "./database";
import { basename, parentPath } from "./files";

export type AssetOperation = "move" | "copy" | "delete";

export function changeAsset(root: string, operation: AssetOperation, source: string, folder?: string) {
	const [assets] = assetDirectories;
	function resolve(path: string) {
		const parts = path.split("/");
		if (parts[0] !== assets || parts.some(part => !part || part.startsWith(".") ||
			part.endsWith(".meta") || /[\\:\x00-\x1f]/.test(part)))
			throw new Error(t(text.selectAssetInAssets));
		let absolute = root;
		for (const part of parts) {
			absolute += "/" + part;
			if (kind(absolute)?.isSymbolicLink()) throw new Error(t(text.symbolicLinkOperation));
		}
		return absolute;
	}

	const kind = (path: string) => lstatSync(path, { throwIfNoEntry: false });
	if (source === assets) throw new Error(t(text.assetsRootOperation));
	const shared = operation === "copy" && internalAssetPath(source);
	const from = shared || resolve(source);
	const info = kind(from);
	if (!info?.isFile() && (shared || !info?.isDirectory())) throw new Error(t(text.theAssetNoLongerExists));
	const sidecar = !shared && kind(from + ".meta");
	if (sidecar && !sidecar.isFile()) throw new Error(t(text.metaIsNotARegularFile));

	function movePair(target: string) {
		if (sidecar) renameSync(from + ".meta", target + ".meta");
		try {
			renameSync(from, target);
		} catch (error) {
			if (sidecar) renameSync(target + ".meta", from + ".meta");
			throw error;
		}
	}

	if (operation === "delete") {
		const staging = parentPath(from) + "/.delete-" + Filesystem.randomToken();
		mkdirSync(staging);
		try { movePair(staging + "/asset"); }
		catch (error) {
			// A failed rollback may have left the sidecar in staging.
			if (!kind(staging + "/asset.meta")) rmSync(staging, { force: true, recursive: true });
			throw error;
		}
		rmSync(staging, { force: true, recursive: true });
		return;
	}

	if (!folder || folder === source || folder.startsWith(source + "/"))
		throw new Error(t(text.nestedAssetDestination));
	const destination = resolve(folder);
	if (!kind(destination)?.isDirectory()) throw new Error(t(text.theDestinationFolderNoLongerExists));

	let name = basename(source);
	const occupied = (path: string) => kind(path) || kind(path + ".meta");
	if (operation === "copy" && folder === parentPath(source)) {
		const dot = info.isDirectory() ? -1 : name.lastIndexOf(".");
		const stem = dot > 0 ? name.slice(0, dot) : name;
		const extension = dot > 0 ? name.slice(dot) : "";
		for (let index = 1; occupied(destination + "/" + name); index++)
			name = stem + (index === 1 ? " " + t(text.copySuffix) : " " + t(text.copySuffix) + " " + index) + extension;
	}
	const target = destination + "/" + name;
	if (occupied(target)) throw new Error(t(text.destinationAssetOrMetaExists));
	if (operation === "move") movePair(target);
	else {
		const staging = destination + "/.copy-" + Filesystem.randomToken();
		mkdirSync(staging);
		try {
			cpSync(from, staging + "/asset", { recursive: true, verbatimSymlinks: true });
			if (sidecar) cpSync(from + ".meta", staging + "/asset.meta");
			if (occupied(target)) throw new Error(t(text.destinationAssetOrMetaExists));
			if (sidecar) renameSync(staging + "/asset.meta", target + ".meta");
			try { renameSync(staging + "/asset", target); }
			catch (error) {
				if (sidecar) rmSync(target + ".meta");
				throw error;
			}
		} finally {
			rmSync(staging, { force: true, recursive: true });
		}
	}
	return folder + "/" + name;
}
