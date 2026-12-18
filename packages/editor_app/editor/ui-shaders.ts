import { compileVariants } from "../../import_slang/editor/variants";
import type { SlangCompiler } from "../../import_slang/editor/slang-compiler";

type EngineIO = { Buffer: typeof Buffer; Filesystem: typeof Filesystem };

export function compileUi(engine: EngineIO, slang: SlangCompiler, path: string, platform: string) {
	const sources = [{ path: "/ui/vibe_ui.slang", text: engine.Filesystem.readText(path) }];
	return compileVariants(engine.Buffer, slang, platform, sources, {
		"ui-vertex": ["vibe_ui", "vertexMain", "vertex", []],
		"ui-mesh": ["vibe_ui", "vertexMesh", "vertex", []],
		"ui-fragment": ["vibe_ui", "fragmentMain", "fragment", ["UI_FRAGMENT=1"]],
	}, ["/ui"], []);
}
