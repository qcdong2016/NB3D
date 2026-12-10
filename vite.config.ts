import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

export default defineConfig(({ command }) => ({
	plugins: [solid({
		dev: false,
		hot: false,
		solid: { generate: "universal", moduleName: "vibe-renderer" },
	})],
	resolve: {
		alias: { "vibe-renderer": fileURLToPath(new URL("./editor/runtime/renderer.js", import.meta.url)) },
	},
	ssr: {
		noExternal: command === "build" ? ["solid-js", "typescript"] : ["solid-js"],
		resolve: { conditions: ["browser"] },
	},
	server: { middlewareMode: true, ws: false, watch: null },
	appType: "custom",
	publicDir: false,
}));
