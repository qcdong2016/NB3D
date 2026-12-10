import { cpSync, lstatSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { assetDirectories } from "./database";
import { basename, parentPath } from "./files";

export type AssetOperation = "move" | "copy" | "delete";

export function changeAsset(root: string, operation: AssetOperation, source: string, folder?: string) {
	const [assets] = assetDirectories;
	function resolve(path: string) {
		const parts = path.split("/");
		if (parts[0] !== assets || parts.some(part => !part || part.startsWith(".") ||
			part.endsWith(".meta") || /[\\:\x00-\x1f]/.test(part)))
			throw new Error("请选择 Assets 下的资源");
		let absolute = root;
		for (const part of parts) {
			absolute += "/" + part;
			if (kind(absolute)?.isSymbolicLink()) throw new Error("无法操作符号链接");
		}
		return absolute;
	}

	const kind = (path: string) => lstatSync(path, { throwIfNoEntry: false });
	if (source === assets) throw new Error("无法操作 Assets 根目录");
	const from = resolve(source);
	const info = kind(from);
	if (!info?.isFile() && !info?.isDirectory()) throw new Error("资源已不存在");
	const sidecar = kind(from + ".meta");
	if (sidecar && !sidecar.isFile()) throw new Error(".meta 不是普通文件");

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
		throw new Error("无法将资源放入自身或子目录");
	const destination = resolve(folder);
	if (!kind(destination)?.isDirectory()) throw new Error("目标目录已不存在");

	let name = basename(source);
	const occupied = (path: string) => kind(path) || kind(path + ".meta");
	if (operation === "copy" && folder === parentPath(source)) {
		const dot = info.isDirectory() ? -1 : name.lastIndexOf(".");
		const stem = dot > 0 ? name.slice(0, dot) : name;
		const extension = dot > 0 ? name.slice(dot) : "";
		for (let index = 1; occupied(destination + "/" + name); index++)
			name = stem + (index === 1 ? " - 副本" : " - 副本 " + index) + extension;
	}
	const target = destination + "/" + name;
	if (occupied(target)) throw new Error("目标已有同名资源或 .meta");
	if (operation === "move") movePair(target);
	else {
		const staging = destination + "/.copy-" + Filesystem.randomToken();
		mkdirSync(staging);
		try {
			cpSync(from, staging + "/asset", { recursive: true, verbatimSymlinks: true });
			if (sidecar) cpSync(from + ".meta", staging + "/asset.meta");
			if (occupied(target)) throw new Error("目标已有同名资源或 .meta");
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
