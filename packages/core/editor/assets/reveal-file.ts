import { t } from "../i18n";
import { text } from "../text";
import { platform, env } from "node:process";
import { win32 } from "node:path";
import { parentPath } from "./files";

export function systemFilePath(path: string) {
	return platform === "win32" ? win32.normalize(path) : path;
}

export async function revealFile(path: string, directory: boolean) {
	if (Filesystem.pathKind(path) !== (directory ? "directory" : "file"))
		throw new Error(t(text.theFileOrFolderNoLongerExists));

	const target = systemFilePath(path);
	if (platform === "win32") {
		const explorer = win32.join(env.SystemRoot ?? "C:\\Windows", "explorer.exe");
		// Explorer can return 1 after forwarding the request to its existing process.
		const exitCode = await Bun.spawn(directory ? [explorer, target] : [explorer, "/select,", target],
			{ stdout: "ignore", stderr: "ignore" }).exited;
		if (exitCode === 0 || exitCode === 1) return;
	} else {
		const command = platform === "darwin"
			? directory ? ["/usr/bin/open", target] : ["/usr/bin/open", "-R", target]
			: ["/usr/bin/xdg-open", directory ? target : parentPath(target) || "/"];
		if (await Bun.spawn(command, { stdout: "ignore", stderr: "ignore" }).exited === 0) return;
	}
	throw new Error(t(text.couldNotOpenTheSystemFileManager));
}
