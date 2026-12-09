import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadSlang, type SlangCompiler } from "../editor/assets/slang-compiler";

const [wasm, output, dxc, ...formats] = Bun.argv.slice(2);
using slang = await loadSlang(resolve(wasm));
if (!slang) throw new Error("Missing Slang WASM in " + wasm);
const root = join(import.meta.dir, "../engine/shaders");
const temp = mkdtempSync(join(tmpdir(), "vibe-shaders-"));

const lit = ["VERTEX_NORMALS=1", "VERTEX_UVS=1", "VERTEX_COLORS=1"];
const skin = ["SKINNED=1", "VERTEX_NORMALS=1", "VERTEX_UVS=1"];
const variants = {
	"ui-vertex": ["vibe_ui", "vertexMain", "vertex", []],
	"ui-mesh": ["vibe_ui", "vertexMesh", "vertex", []],
	"ui-fragment": ["vibe_ui", "fragmentMain", "fragment", ["UI_FRAGMENT=1"]],
	"debug-vertex": ["debug", "vertexMain", "vertex", []],
	"debug-fragment": ["debug", "fragmentMain", "fragment", []],
	"lit-vertex": ["mesh", "vertexMain", "vertex", lit],
	"lit-fragment": ["mesh", "fragmentMain", "fragment", lit],
	"instance-vertex": ["mesh", "vertexMain", "vertex", ["INSTANCED=1", ...lit]],
	"instance-fragment": ["mesh", "fragmentMain", "fragment", ["INSTANCED=1", ...lit, "INSTANCE_FRAGMENT=1"]],
	"skin-vertex": ["mesh", "vertexMain", "vertex", skin],
	"skin-fragment": ["mesh", "fragmentMain", "fragment", skin],
	"water-vertex": ["water", "vertexMain", "vertex", []],
	"water-fragment": ["water", "fragmentMain", "fragment", []],
} satisfies Record<string, [string, string, string, string[]]>;

const targets = {
	metal: "SDL_GPU_SHADERFORMAT_MSL",
	spirv: "SDL_GPU_SHADERFORMAT_SPIRV",
	dxil: "SDL_GPU_SHADERFORMAT_DXIL",
};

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

const lines: string[] = [];
const records: string[] = [];
try {
	// Keep includes and imports inside the compiler's virtual filesystem.
	const virtualRoot = "/shaders";
	slang.FS.mkdir(virtualRoot);
	for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
		const relative = file.parentPath.slice(root.length).replaceAll("\\", "/") + "/" + file.name;
		const destination = virtualRoot + relative;
		if (file.isDirectory()) slang.FS.mkdir(destination);
		else if (file.isFile()) slang.FS.writeFile(destination, readFileSync(join(file.parentPath, file.name), "utf8"));
	}
	for (const format of formats as (keyof typeof targets)[]) {
		const sdlFormat = targets[format];
		for (const [id, [file, entry, stage, macros]] of Object.entries(variants)) {
			const defines = id.startsWith("instance-") ? [...macros, "INSTANCE_HLSL=" + Number(format === "dxil")] : macros;
			const name = file + ".slang";
			const [shader] = slang.compile({
				text: readFileSync(join(root, name), "utf8"), path: virtualRoot + "/" + name,
				searchPaths: [virtualRoot], entry, formats: [format === "dxil" ? "hlsl" : format],
				macros: defines.map(define => {
					const [name, value] = define.split("=");
					return { name, value };
				}),
			});
			const compiled = shader.outputs[0];
			const counts = bindings(compiled.reflection, stage);
			let bytes = compiled.code;
			if (format === "dxil") {
				const input = join(temp, "shader.hlsl");
				const binary = join(temp, "shader.dxil");
				writeFileSync(input, bytes);
				const profile = stage === "vertex" ? "vs_6_0" : "ps_6_0";
				const result = Bun.spawnSync([dxc, "-T", profile, "-E", entry, "-Fo", binary, input],
					{ stdout: "inherit", stderr: "inherit" });
				if (result.exitCode !== 0) throw new Error(`DXC failed to compile ${id}`);
				bytes = readFileSync(binary);
			}
			const symbol = `shader_${format}_${id.replaceAll("-", "_")}`;
			lines.push(`constexpr Uint8 ${symbol}[] = {`);
			for (let offset = 0; offset < bytes.length; offset += 24)
				lines.push("\t" + bytes.subarray(offset, offset + 24).join(", ") + ",");
			lines.push("};");
			const sdlStage = "SDL_GPU_SHADERSTAGE_" + stage.toUpperCase();
			records.push(`\t{"${id}", {sizeof(${symbol}), ${symbol}, "${entry}", ${sdlFormat}, ${sdlStage}, ${counts.join(", ")}, 0}},`);
		}
	}
	lines.push("constexpr CompiledShader shaders[] = {", ...records, "};");
	writeFileSync(output + ".tmp", lines.join("\n") + "\n");
	renameSync(output + ".tmp", output);
} finally {
	rmSync(temp, { recursive: true, force: true });
}
