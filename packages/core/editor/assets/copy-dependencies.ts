import { constants, copyFileSync, lstatSync, mkdirSync, rmdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { t } from "../i18n";
import { text } from "../text";

export function copyAssetDependencies(source: string, target: string, dependencies: readonly string[]) {
	const added: { path: string; metaExisted: boolean }[] = [];
	const directories: { path: string; metaExisted: boolean }[] = [];
	const rollback = () => {
		for (const { path, metaExisted } of added.reverse()) {
			unlinkSync(path);
			if (!metaExisted && lstatSync(path + ".meta", { throwIfNoEntry: false })) unlinkSync(path + ".meta");
		}
		for (const { path, metaExisted } of directories.reverse()) {
			rmdirSync(path);
			if (!metaExisted && lstatSync(path + ".meta", { throwIfNoEntry: false })) unlinkSync(path + ".meta");
		}
	};
	try {
		for (const relative of dependencies) {
			const from = join(dirname(source), relative);
			const to = join(dirname(target), relative);
			if (to === target) throw new Error(t(text.destinationAssetOrMetaFileExists) + " " + relative);
			let directory = dirname(target);
			for (const segment of relative.split("/").slice(0, -1)) {
				directory = join(directory, segment);
				const info = lstatSync(directory, { throwIfNoEntry: false });
				if (!info) {
					mkdirSync(directory);
					directories.push({ path: directory, metaExisted: Boolean(lstatSync(directory + ".meta", { throwIfNoEntry: false })) });
				} else if (!info.isDirectory()) throw new Error(t(text.destinationAssetOrMetaFileExists) + " " + relative);
			}
			const existing = lstatSync(to, { throwIfNoEntry: false });
			if (existing) {
				const hash = Filesystem.contentHash(from);
				if (!existing.isFile() || !hash || hash !== Filesystem.contentHash(to))
					throw new Error(t(text.destinationAssetOrMetaFileExists) + " " + relative);
			} else {
				copyFileSync(from, to, constants.COPYFILE_EXCL);
				added.push({ path: to, metaExisted: Boolean(lstatSync(to + ".meta", { throwIfNoEntry: false })) });
			}
		}
		return rollback;
	} catch (error) {
		rollback();
		throw error;
	}
}
