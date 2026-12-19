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

export async function openInVSCode(root: string, path: string): Promise<void> {
	const file = root + "/" + path;
	if (Filesystem.pathKind(file) !== "file") throw new Error(t(text.theFileOrFolderNoLongerExists));
	const targets = [systemFilePath(root), systemFilePath(file)];
	try {
		if (platform === "win32") {
			const cli = Bun.which("code.cmd");
			const executable = [
				cli && win32.resolve(win32.dirname(cli), "..", "Code.exe"),
				env.LOCALAPPDATA && win32.join(env.LOCALAPPDATA, "Programs", "Microsoft VS Code", "Code.exe"),
				env.ProgramFiles && win32.join(env.ProgramFiles, "Microsoft VS Code", "Code.exe"),
			].find(candidate => candidate && Filesystem.pathKind(candidate) === "file");
			if (executable) {
				Bun.spawn([executable, ...targets], { stdout: "ignore", stderr: "ignore" }).unref();
				return;
			}
		} else {
			const cli = Bun.which("code");
			const command = platform === "darwin" && !cli ? ["/usr/bin/open", "-a", "Visual Studio Code"] : [cli ?? "code"];
			if (await Bun.spawn([...command, ...targets], { stdout: "ignore", stderr: "ignore" }).exited === 0) return;
		}
	} catch {
		// Launch errors and unsuccessful exits share the same localized message.
	}
	throw new Error(t(text.couldNotOpenVSCode));
}
