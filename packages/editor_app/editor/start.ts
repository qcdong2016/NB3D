import { t } from "../../core/editor/i18n";
import { text } from "./text";
import { installUi } from "../../core/editor/runtime/vibe-dom.js";
import { compileBuiltins } from "../../import_slang/editor/builtin-shaders";
import { configureSlang } from "../../import_slang/editor/slang";
import { loadSlang } from "../../import_slang/editor/slang-compiler";
import { createEditorMenus } from "../../core/editor/menu/commands";

declare function require(path: string): unknown;
declare const process: { platform: string };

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
			throw new Error(t(text.editorUsage));
		}
	}
	return { frames, project };
}

export async function startEditor(
	enginePath: string,
	assetsPath: string,
	shaderPath: string,
	loadEditor: () => Promise<typeof import("./entry")>,
) {
	const { frames, project } = options(Bun.argv.slice(2));
	const engine = require(enginePath) as typeof import("../../../build-xcode/bin/engine.node").default;
	engine.EditorLog.start();
	const previousDirectory = engine.Filesystem.currentDirectory();
	const nativePath = engine.Filesystem.absolutePath(enginePath);
	const assets = engine.Filesystem.absolutePath(assetsPath);
	const projectPath = project ? engine.Filesystem.absolutePath(project) : "";
	if (project && !projectPath) throw new Error(t(text.resolveProjectPathFailed) + " " + project);
	const slang = loadSlang(engine);
	configureSlang(slang);
	const shaderRoot = engine.Filesystem.absolutePath(shaderPath);
	if (process.platform === "win32")
		engine.EditorSlang.setDxcDirectory(nativePath.replace(/[/\\][^/\\]+$/, ""));
	const shaders = compileBuiltins(engine, slang, shaderRoot, process.platform);
	if (!engine.Shader.setCompiledShaders(shaders)) throw new Error(t(text.registerBuiltinShadersFailed));
	const nativeUi = engine.start("Vibe Editor", 1280, 720, frames, true);
	try {
		// Preserve the editor's binding names while leaving Bun's own Buffer available.
		const { Buffer: _buffer, ...bindings } = engine;
		Object.assign(globalThis, bindings, { vibe: engine });
		installUi(nativeUi);
		if (!engine.Filesystem.setCurrentDirectory(assets))
			throw new Error(t(text.openEditorAssetsFailed) + " " + assets);
		const { mountEditor, prepareScene, dismissActiveOverlay, canCloseEditor, exitRequested } = await loadEditor();
		const { dispose, updatePlay, inputBlocked, afterBlockedFrame } = mountEditor(projectPath, assets, createEditorMenus, nativePath, engine.observeScene);
		try {
			while (!exitRequested()) {
				updatePlay();
				const blocked = inputBlocked();
				if (!engine.step(prepareScene, dismissActiveOverlay, canCloseEditor, blocked)) break;
				// Draw the overlay before scanning. Keep input blocked while the next frame drains queued events.
				if (blocked) afterBlockedFrame();
				await Bun.sleep(0);
			}
		} finally {
			dispose();
		}
	} finally {
		engine.stop();
		engine.Filesystem.setCurrentDirectory(previousDirectory);
	}
}
