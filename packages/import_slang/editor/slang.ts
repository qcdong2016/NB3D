import { compilePass, compileSurface } from "./variants";
import type { SurfaceParameter } from "../../editor_app/editor/assets/importers";
import { t } from "../../editor_app/editor/i18n";
import { text } from "./text";
import { basename, parentPath } from "../../editor_app/editor/assets/files";
import { editorShaderTargets, type SlangCompiler } from "./slang-compiler";

declare const Bun: { SHA256: { hash(value: string, encoding: "hex"): string } };

let configuration: { slang: SlangCompiler; buffer: typeof Buffer; platform: string } | undefined;

export function configureSlang(slang: SlangCompiler, buffer: typeof Buffer, platform: string) {
	configuration = { slang, buffer, platform };
}

function surfaceHeader(source: string) {
	const parameters: SurfaceParameter[] = [];
	const fields: string[] = [], textures: string[] = [];
	for (const line of source.split(/\r?\n/)) {
		if (!/^\s*\/\/\s*@(param|texture)\b/.test(line)) continue;
		const match = line.match(/^\s*\/\/\s*@(param|texture)\s+([a-zA-Z_]\w*)(?:\s+(\S+))?\s*$/);
		if (!match || parameters.some(param => param.name === match[2])) throw new Error(t(text.invalidParameter) + " " + line);
		const [, kind, name, raw] = match;
		if (kind === "texture") {
			if (raw || textures.length >= 4) throw new Error(t(text.invalidParameter) + " " + line);
			const slot = textures.length + 1;
			textures.push(`[[vk::binding(${slot}, 2)]] Sampler2D ${name} : register(t${slot}, space2) : register(s${slot}, space2);`);
			parameters.push({ name, defaultValue: null });
		} else {
			const defaultValue = Number(raw);
			if (!Number.isFinite(Math.fround(defaultValue)) || fields.length >= 16)
				throw new Error(t(text.invalidParameter) + " " + line);
			fields.push("float " + name + ";");
			parameters.push({ name, defaultValue });
		}
	}
	const values = fields.map((_, i) => "gFrame.parameters[" + (i >> 2) + "][" + (i % 4) + "]").join(", ") || "0.0";
	const header = textures.join("\n") + "\nstruct SurfaceParams { " + (fields.join(" ") || "float unused;") + " };\n" +
		"SurfaceParams surfaceParams() { SurfaceParams p = { " + values + " }; return p; }\n";
	return { parameters, header, textureCount: textures.length };
}

export interface ShaderSource {
	path: string;
	source: string;
}

export function isShaderSource(path: string) {
	return /\.(?:slang|slangh|h|hlsl|hlsli)$/i.test(path);
}

export function shaderSources(files: readonly ShaderSource[]) {
	const sources = new Map(files.map(file => [file.source, file.path]));
	const root = "/nb3d-project";
	let snapshot: { path: string; text: string }[] | undefined;
	let fingerprint: string | undefined;

	return {
		fingerprint() {
			return fingerprint ??= Bun.SHA256.hash(JSON.stringify([configuration?.slang.version, configuration?.platform,
				files.map(file => [file.path, Filesystem.contentHash(file.source)])]), "hex");
		},
		compile(source: string) {
			if (!configuration) throw new Error(t(text.theSlangCompilerIsNotInitialized));
			const { slang, buffer, platform } = configuration;
			const path = sources.get(source);
			if (!path) throw new Error(t(text.theShaderSourceFileIsOutsideTheProjectSAssetsFolder));
			snapshot ??= files.map(file => ({
				path: root + "/" + file.path, text: Filesystem.readText(file.source),
			}));
			const virtualPath = root + "/" + path;
			const code = snapshot.find(file => file.path === virtualPath)!.text;
			const searchPaths = [parentPath(virtualPath), root + "/Assets", root];
			const pass = code.match(/^\s*\/\/\s*@pass\s+(Debug|Water|Layered|Particle|Skybox|PostProcess|SSAO|ShadowClear|EnvironmentFilter|ScreenEffects)\s*$/m);
			if (pass) {
				const compiled = compilePass(buffer, slang, platform, snapshot, searchPaths,
					basename(path).slice(0, -6), pass[1] === "Layered" || pass[1] === "Water");
				return { ...compiled, pass: pass[1] };
			}
			if (/^\s*\/\/\s*@surface\s*$/m.test(code)) {
				const { parameters, header, textureCount } = surfaceHeader(code);
				const engine = root + "/Internal/Shaders/Engine";
				const files = [...snapshot, { path: engine + "/nb3d-surface.slangh",
					text: header + '#include "' + virtualPath + '"' }];
				const compiled = compileSurface(buffer, slang, platform, files, [engine, ...searchPaths], textureCount,
					/^\s*\/\/\s*@vertex\s*$/m.test(code));
				return { ...compiled, parameters };
			}
			const entries = slang.compile({
				sources: snapshot, path: virtualPath, formats: editorShaderTargets,
				searchPaths,
			}).map(entry => ({
				name: entry.name,
				outputs: entry.outputs.map(output => ({ ...output, code: output.code.toBytes().toBase64() })),
			}));
			return { version: 1, compiler: slang.version, entries };
		},
	};
}
