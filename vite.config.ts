import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
	plugins: [solid({ solid: { generate: "universal", moduleName: "vibe-renderer" } })],
	resolve: {
		alias: { "vibe-renderer": local("./editor/renderer.js") },
		conditions: ["browser"],
	},
	publicDir: false,
	build: {
		outDir: "build/bin/editor",
		emptyOutDir: true,
		minify: false,
		lib: {
			entry: local("./editor/main.tsx"),
			name: "VibeEditor",
			formats: ["iife"],
			fileName: () => "main.js",
		},
	},
});
