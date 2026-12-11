import { t } from "../i18n";
import { editorAsset, editorBindings } from "../runtime/paths";

export const scriptProjectFiles = ["package.json", "tsconfig.json", "vibe-script.d.ts", "vite.config.mjs", "bind.d.ts"];
export const scriptTemplateFile = (name: string) =>
	name === "bind.d.ts" ? editorBindings() : editorAsset("project-template/" + name);
export const scriptConfigFiles = [...scriptProjectFiles, "bun.lock"];

export function isScriptInput(path: string) {
	return /\.(?:[cm]?[jt]sx?|json)$/i.test(path);
}

function projectProcessOptions(cwd: string) {
	const env = { ...process.env };
	// F5's inspector socket belongs to the editor process.
	for (const name of Object.keys(env)) {
		if (name.startsWith("BUN_INSPECT")) delete env[name];
	}
	return { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" } as const;
}

export async function installScriptDependencies(root: string) {
	const child = Bun.spawn([process.execPath, "install"], projectProcessOptions(root));
	const [exitCode, stdout, stderr] = await Promise.all([child.exited, child.stdout.text(), child.stderr.text()]);
	if (exitCode !== 0) throw new Error(t("couldNotInstallScriptDependencies") + "\n" + (stderr.trim() || stdout.trim()));
}
