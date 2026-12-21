import { compileVariants } from "../../import_slang/editor/variants";
import type { SlangCompiler } from "../../import_slang/editor/slang-compiler";

type EngineIO = { Buffer: typeof Buffer; Filesystem: typeof Filesystem };

export function compileUi(engine: EngineIO, slang: SlangCompiler, path: string, platform: string) {
	const sources = ["nb3d_ui", "mipmap", "particles"].map(name => ({
		path: "/ui/" + name + ".slang", text: engine.Filesystem.readText(path + "/" + name + ".slang"),
	}));
	return compileVariants(engine.Buffer, slang, platform, sources, {
		particles: ["particles", "particleMain", "compute", []],
		mipmap: ["mipmap", "mipmapMain", "compute", []],
		"ui-vertex": ["nb3d_ui", "vertexMain", "vertex", []],
		"ui-mesh": ["nb3d_ui", "vertexMesh", "vertex", []],
		"ui-fragment": ["nb3d_ui", "fragmentMain", "fragment", ["UI_FRAGMENT=1"]],
	}, ["/ui"], []);
}
