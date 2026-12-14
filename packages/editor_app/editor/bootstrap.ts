import { createServer, createServerModuleRunner } from "vite";
import { startEditor } from "./start";

const root = import.meta.dir + "/../../..";
const vite = await createServer({ root });
try {
	const runner = createServerModuleRunner(vite.environments.ssr, { hmr: false });
	try {
		await startEditor(root + "/build-xcode/bin/engine.node", root + "/assets", root + "/packages/import_slang/native/shaders",
			() => runner.import<typeof import("./entry")>("/packages/editor_app/editor/entry.ts"));
	} finally {
		await runner.close();
	}
} finally {
	await vite.close();
}
