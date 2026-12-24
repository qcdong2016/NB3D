import { type SlangCompiler, type SlangTarget } from "./slang-compiler";

const fade = ["MESH_FRAGMENT=1", "LOD_FADE_CROSSFADE=1"];
const skin = ["SKINNED=1"];
type Variants = Record<string, [string, string, string, string[]]>;
const meshVariants: Variants = {
	"lit-motion-vertex": ["mesh", "vertexMain", "vertex", ["MOTION_VECTOR=1"]],
	"skin-motion-vertex": ["mesh", "vertexMain", "vertex", ["MOTION_VECTOR=1", ...skin]],
	"lit-vertex": ["mesh", "vertexMain", "vertex", []],
	"lit-fragment": ["mesh", "fragmentMain", "fragment", ["MESH_FRAGMENT=1"]],
	"instance-vertex": ["mesh", "vertexMain", "vertex", ["INSTANCED=1"]],
	"instance-fragment": ["mesh", "fragmentMain", "fragment", ["INSTANCED=1", "MESH_FRAGMENT=1"]],
	"lit-fade-fragment": ["mesh", "fragmentMain", "fragment", fade],
	"instance-fade-fragment": ["mesh", "fragmentMain", "fragment", ["INSTANCED=1", ...fade]],
	"skin-vertex": ["mesh", "vertexMain", "vertex", skin],
	"skin-fragment": ["mesh", "fragmentMain", "fragment", [...skin, "MESH_FRAGMENT=1"]],
};

// Keep the SDL resource counts used by the renderer for each stage.
function bindings(reflection: ReturnType<SlangCompiler["compile"]>[number]["outputs"][number]["reflection"], stage: string) {
	let textures = 0, samplers = 0, storageTextures = 0, storageBuffers = 0, uniforms = 0;
	const parameters = [...reflection.parameters,
		...reflection.entryPoints.filter(entry => entry.stage === stage).flatMap(entry => entry.parameters)];
	for (const parameter of parameters) {
		if (parameter.stage && parameter.stage !== stage) continue;
		const { kind, baseShape, access } = parameter.type;
		// Slang also reports globals belonging to the opposite stage. Metal places
		// storage buffers immediately after the uniforms of the current stage.
		if (kind === "constantBuffer" && (stage === "compute" || parameter.binding?.space === (stage === "vertex" ? 1 : 3)))
			uniforms++;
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

export function compilePass(buffer: typeof Buffer, slang: SlangCompiler, platform: string,
	sources: { path: string; text: string }[], searchPaths: string[], file: string, supportsFade: boolean) {
	const variants: Variants = {
		vertex: [file, "vertexMain", "vertex", []],
		fragment: [file, "fragmentMain", "fragment", ["MESH_FRAGMENT=1"]],
	};
	if (supportsFade) variants["fade-fragment"] = [file, "fragmentMain", "fragment", fade];
	const binary = compileVariants(buffer, slang, platform, sources, variants, searchPaths, []);
	return { binary, entries: Object.keys(variants).length };
}

export function compileSurface(buffer: typeof Buffer, slang: SlangCompiler, platform: string,
	sources: { path: string; text: string }[], searchPaths: string[], textureCount: number, deform: boolean) {
	const slot = textureCount + 1;
	const macros = ["PROJECT_SURFACE=1", "SHADOW_SLOT=" + slot, "SHADOW_TEXTURE=t" + slot, "SHADOW_SAMPLER=s" + slot];
	if (deform) macros.push("PROJECT_VERTEX=1");
	const binary = new buffer();
	binary.writeVarint(deform ? 1 : 0);
	const stages = compileVariants(buffer, slang, platform, sources, meshVariants, searchPaths, macros, textureCount);
	binary.writeBytes(stages);
	return { binary, entries: Object.keys(meshVariants).length };
}

export function compileVariants(buffer: typeof Buffer, slang: SlangCompiler, platform: string,
	sources: { path: string; text: string }[], variants: Variants, searchPaths: string[], extra: string[], textureCount = 0) {
	const formats: SlangTarget[] = ["spirv"];
	if (platform === "darwin") formats.push("metal");
	// The GPU loader picks the first supported format. Keep DXBC for Shader Model 5.1 devices.
	if (platform === "win32") formats.push("dxil", "dxbc");
	const shaders = new buffer();
	const entries = Object.entries(variants);
	shaders.writeVarint(entries.length * formats.length);
	for (const format of formats) {
		for (const [id, [file, entry, stage, macros]] of entries) {
			// Metal maps b0 and t0 to the same buffer index, so gFrame occupies buffer(0).
			// D3D12 has a separate SRV range and SDL expects the first vertex buffer SRV at t0.
			const defines = [...macros, ...extra];
			if (stage === "compute" && format === "metal") defines.push("METAL_BUFFERS=1");
			if (id === "instance-vertex")
				defines.push("INSTANCE_BUFFER=" + (format === "metal" ? "t1" : "t0"));
			if (file === "mesh") {
				const layered = !extra.includes("PROJECT_SURFACE=1");
				const ao = layered ? 6 : textureCount + 2;
				const storage = format === "metal" ? (layered ? 3 : 2) : ao + 2;
				defines.push("AO_SLOT=" + ao, "AO_TEXTURE=t" + ao, "AO_SAMPLER=s" + ao,
					"ENV_SLOT=" + (ao + 1), "ENV_TEXTURE=t" + (ao + 1), "ENV_SAMPLER=s" + (ao + 1),
					"LIGHT_SLOT=" + (ao + 2), "LIGHT_REGISTER=t" + storage,
					"GRID_SLOT=" + (ao + 3), "GRID_REGISTER=t" + (storage + 1));
			}
			const [compiled] = slang.compile({
				sources, path: searchPaths[0] + "/" + file + ".slang", searchPaths, entry, formats: [format],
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
