import { createServer, createServerModuleRunner } from "vite";
import { installUi } from "../engine/ui/vibe-dom.js";
import { createEditorMenus } from "./menu/commands";

declare function require(path: string): unknown;

declare const Bun: {
	argv: string[];
	sleep(ms: number): Promise<void>;
};

function options(args: string[]) {
	let frames = 0;
	let project = "";
	for (let index = 0; index < args.length; index++) {
		const option = args[index];
		const value = args[++index];
		if (option === "--frames" && /^\d+$/.test(value ?? "") && Number(value) <= 0xffffffff) {
			frames = Number(value);
		} else if (option === "--project" && value) {
			project = value;
		} else {
			throw new Error("Usage: bun run editor [--frames count] [--project directory]");
		}
	}
	return { frames, project };
}

const { frames, project } = options(Bun.argv.slice(2));
const engine = require(import.meta.dir + "/../build-xcode/bin/engine.node") as typeof import("../build-xcode/bin/engine.node").default;
const previousDirectory = engine.Filesystem.currentDirectory();
const assets = engine.Filesystem.absolutePath(import.meta.dir + "/../assets");
const projectPath = project ? engine.Filesystem.absolutePath(project) : "";
if (project && !projectPath) throw new Error("无法解析项目路径 " + project);
const vite = await createServer({ root: import.meta.dir + "/.." });
try {
	const runner = createServerModuleRunner(vite.environments.ssr, { hmr: false });
	try {
		const nativeUi = engine.start("Vibe Editor", 1280, 720, frames);
		try {
			// Preserve the editor's binding names while leaving Bun's own Buffer available.
			const { Buffer: _buffer, ...bindings } = engine;
			Object.assign(globalThis, bindings, { vibe: engine });
			installUi(nativeUi);
			if (!engine.Filesystem.setCurrentDirectory(assets))
				throw new Error("无法打开编辑器资源目录 " + assets);
			const { mountEditor, prepareScene, dismissActiveOverlay, canCloseEditor, exitRequested } =
				await runner.import<typeof import("./main")>("/editor/main.tsx");
			const dispose = mountEditor(projectPath, assets, createEditorMenus);
			try {
				while (!exitRequested() && engine.step(prepareScene, dismissActiveOverlay, canCloseEditor)) await Bun.sleep(0);
			} finally {
				dispose();
			}
		} finally {
			engine.stop();
			engine.Filesystem.setCurrentDirectory(previousDirectory);
		}
	} finally {
		await runner.close();
	}
} finally {
	await vite.close();
}
