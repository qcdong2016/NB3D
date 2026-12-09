import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import solid from "vite-plugin-solid";
import { rewriteVibeMenu } from "./editor/menu/rewrite";

function vibeMenu(): Plugin {
	return {
		name: "vibe-menu",
		enforce: "pre",
		transform(code, id) {
			const file = id.split("?")[0];
			if (!file.includes("/editor/") || (!file.endsWith(".ts") && !file.endsWith(".tsx")) || !code.includes("@VibeMenu"))
				return null;
			return { code: rewriteVibeMenu(code), map: null };
		},
	};
}

export default defineConfig({
	plugins: [vibeMenu(), solid({
		dev: false,
		hot: false,
		solid: { generate: "universal", moduleName: "vibe-renderer" },
	})],
	resolve: {
		alias: { "vibe-renderer": fileURLToPath(new URL("./editor/renderer.js", import.meta.url)) },
	},
	ssr: {
		noExternal: ["solid-js"],
		resolve: { conditions: ["browser"] },
	},
	server: { middlewareMode: true, ws: false, watch: null },
	appType: "custom",
	publicDir: false,
});
