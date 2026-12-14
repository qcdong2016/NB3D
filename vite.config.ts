import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

export default defineConfig({
	plugins: [solid({
		dev: false,
		hot: false,
		solid: { generate: "universal", moduleName: "vibe-renderer" },
	})],
	resolve: {
		alias: { "vibe-renderer": fileURLToPath(new URL("./packages/core/editor/runtime/renderer.js", import.meta.url)) },
	},
	ssr: {
		noExternal: ["solid-js", "@solid-primitives/i18n"],
		resolve: { conditions: ["browser"] },
	},
	build: {
		ssr: "packages/editor_app/editor/standalone.ts",
		target: "esnext",
		emptyOutDir: false,
		minify: true,
		rollupOptions: { output: { entryFileNames: "vibe-editor.js", codeSplitting: false } },
	},
	server: { middlewareMode: true, ws: false, watch: null },
	appType: "custom",
	publicDir: false,
});
