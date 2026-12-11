import ts from "typescript";
import { defineConfig } from "vite";

const input = [...new Bun.Glob("Assets/**/*.[tT][sS]").scanSync()]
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
			if (!/\.ts$/i.test(id) || !id.includes("/Assets/")) return;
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
		ssr: true,
		manifest: true,
		rollupOptions: {
			input: input.length ? input : "vibe-script.d.ts",
			external: ["vibe:script"],
			output: { format: "cjs", preserveModules: true, preserveModulesRoot: "Assets", entryFileNames: "[name].cjs" },
		},
	},
});
