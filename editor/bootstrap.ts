import { createServer, createServerModuleRunner } from "vite";
import { installUi } from "../engine/ui/vibe-dom.js";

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
const assets = import.meta.dir + "/../assets";
const vite = await createServer({ root: import.meta.dir + "/.." });
try {
	const runner = createServerModuleRunner(vite.environments.ssr, { hmr: false });
	try {
		const nativeUi = engine.startEditor(assets, project, frames);
		try {
			// Preserve the editor's binding names while leaving Bun's own Buffer available.
			const { Buffer: _buffer, ...bindings } = engine;
			Object.assign(globalThis, bindings, { vibe: engine });
			installUi(nativeUi);
			await runner.import("/editor/main.tsx");
			while (engine.stepEditor()) await Bun.sleep(0);
		} finally {
			engine.stopEditor();
		}
	} finally {
		await runner.close();
	}
} finally {
	await vite.close();
}
