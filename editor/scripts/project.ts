import { t } from "../i18n";
import { isRecord, readJson, writeJson } from "../assets/files";
import { editorAsset, editorBindings } from "../runtime/paths";
import { logEditor } from "../workspace/console-log";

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

function runProjectCommand(root: string, args: string[], failure: string) {
	const result = Bun.spawnSync([process.execPath, ...args], projectProcessOptions(root));
	const stdout = result.stdout.toString().trim();
	const stderr = result.stderr.toString().trim();
	if (!result.success) throw new Error([`${failure}（${root}）`, stdout, stderr].filter(Boolean).join("\n"));
	logEditor("info", t("scriptBuild"), stdout);
	logEditor("debug", t("scriptBuild"), stderr);
}

function prepareScriptBuild(root: string) {
	const manifest = root + "/package.json";
	const missing = Filesystem.pathKind(manifest) === "missing";
	const project = missing ? {} : readJson(manifest);
	if (!isRecord(project) || (project.scripts !== undefined && !isRecord(project.scripts)))
		throw new Error(t("invalidProjectPackageJson", { path: manifest }));
	const scripts = project.scripts ?? {};
	const template = readJson(editorAsset("project-template/package.json"));
	if (!isRecord(template) || !isRecord(template.scripts) || typeof template.scripts.build !== "string" ||
		!isRecord(template.devDependencies)) throw new Error(t("theEditorIsMissingAValidScriptProjectTemplate"));

	if (typeof scripts.build !== "string" || !scripts.build.trim()) {
		if (project.devDependencies !== undefined && !isRecord(project.devDependencies))
			throw new Error(t("invalidProjectDevDependencies", { path: manifest }));
		const devDependencies = { ...project.devDependencies };
		for (const [name, version] of Object.entries(template.devDependencies)) {
			if (!Object.hasOwn(devDependencies, name) &&
				!(isRecord(project.dependencies) && Object.hasOwn(project.dependencies, name))) devDependencies[name] = version;
		}
		for (const name of scriptProjectFiles) {
			const path = root + "/" + name;
			if (name !== "package.json" && Filesystem.pathKind(path) === "missing" &&
				!Filesystem.copyFile(scriptTemplateFile(name), path))
				throw new Error(t("writeScriptConfigFailed", { path }));
		}
		if (!writeJson(manifest, {
			...(missing ? template : project), scripts: { ...scripts, build: template.scripts.build }, devDependencies,
		})) throw new Error(t("writeScriptBuildCommandsFailed", { path: manifest }));
		scripts.build = template.scripts.build;
	}

	if (scripts.build === template.scripts.build && Object.keys(template.devDependencies).some(name =>
		Filesystem.pathKind(`${root}/node_modules/${name}/package.json`) !== "file"))
		runProjectCommand(root, ["install"], t("couldNotInstallScriptDependencies"));
}

export function buildProjectScripts(root: string, directory: string) {
	prepareScriptBuild(root);
	runProjectCommand(root, ["run", "--cwd", root, "--bun", "build", "--outDir", directory], t("projectScriptBuildFailed"));
}
