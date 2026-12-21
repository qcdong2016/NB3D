import ts from "typescript";
import { defineConfig } from "vite";
import { compileSolid } from "./solid.mjs";

const input = [...new Bun.Glob("Assets/**/*.{[tT][sS],[tT][sS][xX]}").scanSync()]
	.filter(path => !path.toLowerCase().endsWith(".d.ts")).sort();
const config = ts.getParsedCommandLineOfConfigFile("tsconfig.json", {}, {
	...ts.sys,
	onUnRecoverableConfigFileDiagnostic(error) { throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n")); },
});

export default defineConfig({
	plugins: [{
		name: "standard-decorators",
		enforce: "pre",
		transform(code, id) {
			if (!/\.tsx?$/i.test(id) || !id.includes("/Assets/")) return;
			if (/\.tsx$/i.test(id)) code = compileSolid(code, id);
			return ts.transpileModule(code, {
				fileName: id,
				compilerOptions: {
					...config.options, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
					sourceMap: false, inlineSourceMap: false,
				},
			}).outputText;
		},
	}],
	resolve: { tsconfigPaths: true },
	ssr: { noExternal: true },
	publicDir: false,
	build: {
		outDir: "Library/Scripts/Build",
		ssr: true,
		manifest: true,
		rollupOptions: {
			input: input.length ? input : "nb3d-script.d.ts",
			external: ["nb3d:script", "nb3d-renderer", "solid-js", "solid-js/store"],
			output: { format: "cjs", preserveModules: true, preserveModulesRoot: "Assets", entryFileNames: "[name].cjs" },
		},
	},
});
