import { isRecord, readJson, writeJson } from "../assets/files";
import { editorAsset } from "../runtime/paths";
import { logEditor } from "../workspace/console-log";

export const scriptProjectFiles = ["package.json", "tsconfig.json", "vibe-script.d.ts", "vite.config.mjs"];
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
	if (exitCode !== 0) throw new Error("安装脚本依赖失败\n" + (stderr.trim() || stdout.trim()));
}

function runProjectCommand(root: string, args: string[], failure: string) {
	const result = Bun.spawnSync([process.execPath, ...args], projectProcessOptions(root));
	const stdout = result.stdout.toString().trim();
	const stderr = result.stderr.toString().trim();
	if (!result.success) throw new Error([`${failure}（${root}）`, stdout, stderr].filter(Boolean).join("\n"));
	logEditor("info", "脚本构建", stdout);
	logEditor("debug", "脚本构建", stderr);
}

function prepareScriptBuild(root: string) {
	const manifest = root + "/package.json";
	const missing = Filesystem.pathKind(manifest) === "missing";
	const project = missing ? {} : readJson(manifest);
	if (!isRecord(project) || (project.scripts !== undefined && !isRecord(project.scripts)))
		throw new Error("项目 package.json 无效：" + manifest);
	const scripts = project.scripts ?? {};
	const template = readJson(editorAsset("project-template/package.json"));
	if (!isRecord(template) || !isRecord(template.scripts) || typeof template.scripts.build !== "string" ||
		!isRecord(template.devDependencies)) throw new Error("编辑器缺少有效的脚本项目模板");

	if (typeof scripts.build !== "string" || !scripts.build.trim()) {
		if (project.devDependencies !== undefined && !isRecord(project.devDependencies))
			throw new Error("项目 package.json 的 devDependencies 无效：" + manifest);
		const devDependencies = { ...project.devDependencies };
		for (const [name, version] of Object.entries(template.devDependencies)) {
			if (!Object.hasOwn(devDependencies, name) &&
				!(isRecord(project.dependencies) && Object.hasOwn(project.dependencies, name))) devDependencies[name] = version;
		}
		for (const name of scriptProjectFiles) {
			const path = root + "/" + name;
			if (name !== "package.json" && Filesystem.pathKind(path) === "missing" &&
				!Filesystem.copyFile(editorAsset("project-template/" + name), path))
				throw new Error("无法写入脚本构建配置：" + path);
		}
		if (!writeJson(manifest, {
			...(missing ? template : project), scripts: { ...scripts, build: template.scripts.build }, devDependencies,
		})) throw new Error("无法写入脚本构建命令：" + manifest);
		scripts.build = template.scripts.build;
	}

	if (scripts.build === template.scripts.build && Object.keys(template.devDependencies).some(name =>
		Filesystem.pathKind(`${root}/node_modules/${name}/package.json`) !== "file"))
		runProjectCommand(root, ["install"], "安装脚本依赖失败");
}

export function buildProjectScripts(root: string, directory: string) {
	prepareScriptBuild(root);
	runProjectCommand(root, ["run", "--cwd", root, "--bun", "build", "--outDir", directory], "项目脚本构建失败");
}
