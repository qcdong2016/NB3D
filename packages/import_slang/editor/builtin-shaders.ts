import { type SlangCompiler, type SlangTarget } from "./slang-compiler";

type EngineIO = { Buffer: typeof Buffer; Filesystem: typeof Filesystem };

const lit = ["VERTEX_NORMALS=1", "VERTEX_UVS=1", "VERTEX_COLORS=1"];
const skin = ["SKINNED=1", "VERTEX_NORMALS=1", "VERTEX_UVS=1"];
const variants = {
	"ui-vertex": ["vibe_ui", "vertexMain", "vertex", []],
	"ui-mesh": ["vibe_ui", "vertexMesh", "vertex", []],
	"ui-fragment": ["vibe_ui", "fragmentMain", "fragment", ["UI_FRAGMENT=1"]],
	"debug-vertex": ["debug", "vertexMain", "vertex", []],
	"debug-fragment": ["debug", "fragmentMain", "fragment", []],
	"lit-vertex": ["mesh", "vertexMain", "vertex", lit],
	"layered-fragment": ["mesh", "fragmentMain", "fragment", [...lit, "MESH_FRAGMENT=1", "LAYERED=1"]],
	"river-fragment": ["mesh", "fragmentMain", "fragment", [...lit, "MESH_FRAGMENT=1", "RIVER=1"]],
	"lit-fragment": ["mesh", "fragmentMain", "fragment", [...lit, "MESH_FRAGMENT=1"]],
	"instance-vertex": ["mesh", "vertexMain", "vertex", ["INSTANCED=1", ...lit]],
	"instance-fragment": ["mesh", "fragmentMain", "fragment", ["INSTANCED=1", ...lit, "MESH_FRAGMENT=1"]],
	"skin-vertex": ["mesh", "vertexMain", "vertex", skin],
	"skin-fragment": ["mesh", "fragmentMain", "fragment", [...skin, "MESH_FRAGMENT=1"]],
	"water-vertex": ["water", "vertexMain", "vertex", []],
	"water-fragment": ["water", "fragmentMain", "fragment", []],
} satisfies Record<string, [string, string, string, string[]]>;

// Keep the SDL resource counts used by the renderer for each stage.
function bindings(reflection: ReturnType<SlangCompiler["compile"]>[number]["outputs"][number]["reflection"], stage: string) {
	let textures = 0, samplers = 0, storageTextures = 0, storageBuffers = 0, uniforms = 0;
	const parameters = [...reflection.parameters,
		...reflection.entryPoints.filter(entry => entry.stage === stage).flatMap(entry => entry.parameters)];
	for (const parameter of parameters) {
		if (parameter.stage && parameter.stage !== stage) continue;
		const { kind, baseShape, access } = parameter.type;
		if (kind === "constantBuffer") uniforms++;
		if (kind === "samplerState" && stage === "fragment") samplers++;
		if (kind === "shaderStorageBuffer" || baseShape === "structuredBuffer" || baseShape === "byteAddressBuffer")
			storageBuffers++;
		else if (kind === "resource") {
			if (access && access !== "read") storageTextures++;
			else if (stage === "fragment") textures++;
		}
	}
	return [Math.max(textures, samplers), storageTextures, storageBuffers, uniforms];
}

export function compileBuiltins(engine: EngineIO, slang: SlangCompiler, sourceRoot: string, platform: string) {
	const root = "/shaders";
	const sources: { path: string; text: string }[] = [];
	const directories = [sourceRoot];
	for (let directory = directories.pop(); directory; directory = directories.pop()) {
		for (const path of engine.Filesystem.list(directory, true)) {
			if (path.endsWith("/")) directories.push(path.slice(0, -1));
			else sources.push({ path: root + path.slice(sourceRoot.length), text: engine.Filesystem.readText(path) });
		}
	}

	const formats: SlangTarget[] = ["spirv"];
	if (platform === "darwin") formats.push("metal");
	// Shader::load picks the first supported format. Keep DXBC for Shader Model 5.1 devices.
	if (platform === "win32") formats.push("dxil", "dxbc");
	const shaders = new engine.Buffer();
	const entries = Object.entries(variants);
	shaders.writeVarint(entries.length * formats.length);
	for (const format of formats) {
		for (const [id, [file, entry, stage, macros]] of entries) {
			// Metal maps b0 and t0 to the same buffer index, so gFrame occupies buffer(0).
			// D3D12 has a separate SRV range and SDL expects the first vertex buffer SRV at t0.
			const defines = id === "instance-vertex"
				? [...macros, "INSTANCE_BUFFER=" + (format === "metal" ? "t1" : "t0")]
				: macros;
			const [compiled] = slang.compile({
				sources, path: root + "/" + file + ".slang", searchPaths: [root], entry, formats: [format],
				macros: defines.map(define => {
					const [name, value] = define.split("=");
					return { name, value };
				}),
			});
			const output = compiled.outputs[0];
			shaders.writeString(id);
			shaders.writeString(compiled.name);
			shaders.writeString(format);
			shaders.writeString(stage);
			shaders.writeBytes(output.code);
			for (const count of bindings(output.reflection, stage)) shaders.writeVarint(count);
		}
	}
	return shaders;
}
