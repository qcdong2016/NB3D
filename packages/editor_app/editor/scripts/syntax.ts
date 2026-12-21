import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

export function checkScriptSyntax(root: string, files: readonly string[]) {
	if (!files.length) return;
	// Bun 1.4.3 dispatches a package.json "check" script before its built-in checker.
	const base = realpathSync(root);
	const cwd = mkdtempSync(join(realpathSync(tmpdir()), "nb3d-script-check-"));
	try {
		writeFileSync(join(cwd, "package.json"), "{}");
		writeFileSync(join(cwd, "files.txt"), files.map(file => JSON.stringify(join(base, file).replaceAll("\\", "/"))).join("\n"));
		// In standalone builds process.execPath is the editor. Run its embedded Bun CLI.
		const env: NodeJS.ProcessEnv = { ...process.env, BUN_BE_BUN: "1" };
		for (const name of Object.keys(env)) {
			if (name.startsWith("BUN_INSPECT")) delete env[name];
		}
		const config = join(base, "tsconfig.json");
		const args = [process.execPath, "check", "--noCheck", "--no-pretty"];
		if (existsSync(config)) args.push("-p", config);
		const result = Bun.spawnSync([...args, "@files.txt"], { cwd, env, stdin: "ignore" });
		if (result.success) return;
		const output = [result.stderr.toString(), result.stdout.toString()].filter(Boolean).join("\n").trim();
		const diagnostics = output.split(/\r?\n/).flatMap(line => {
			const location = /^(.*)\((\d+),(\d+)\): (error TS.*)$/.exec(line);
			if (!location) return line.startsWith("error ") ? [line] : [];
			const [, path, row, column, message] = location;
			return [`${relative(base, resolve(cwd, path)).replaceAll("\\", "/")}:${row}:${column}: ${message}`];
		});
		throw new Error(diagnostics.join("\n") || output || String(result.exitCode));
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}
