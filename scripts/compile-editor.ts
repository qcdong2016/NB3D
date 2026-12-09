import { join } from "node:path";
import { build } from "vite";

const [directory, target, targetExecutable] = Bun.argv.slice(2);
if (!directory) throw new Error("Usage: bun scripts/compile-editor.ts <build-directory>");
const entry = join(directory, "standalone.js");

await build({
	build: {
		ssr: "editor/standalone.ts",
		target: "esnext",
		outDir: directory,
		emptyOutDir: false,
		minify: false,
		rollupOptions: { output: { entryFileNames: "standalone.js", codeSplitting: false } },
	},
});

const executable = join(directory, process.platform === "win32" ? "vibe-editor.exe" : "vibe-editor");
const options: string[] = [];
if (target) options.push("--target=" + target);
if (targetExecutable) options.push("--compile-executable-path=" + targetExecutable);
const result = Bun.spawnSync([process.execPath, "build", "--compile", ...options, entry, "--outfile", executable],
	{ stdout: "inherit", stderr: "inherit" });
if (result.exitCode !== 0) throw new Error("Bun failed to compile the editor");

if (process.platform === "darwin") {
	// Bun's cross-compiler changes bytes covered by the original x86_64 signature.
	const signature = Bun.spawnSync(["/usr/bin/codesign", "--force", "--sign", "-", executable],
		{ stdout: "inherit", stderr: "inherit" });
	if (signature.exitCode !== 0) throw new Error("Could not sign the macOS editor executable");
}
