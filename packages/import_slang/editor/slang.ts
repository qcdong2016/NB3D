import { t } from "../../core/editor/i18n";
import { text } from "./text";
import { parentPath } from "../../core/editor/assets/files";
import { editorShaderTargets, type SlangCompiler } from "./slang-compiler";

declare const Bun: { SHA256: { hash(value: string, encoding: "hex"): string } };

let slang: SlangCompiler | undefined;

export function configureSlang(compiler: SlangCompiler | undefined) {
	slang = compiler;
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
	const root = "/vibe-project";
	let snapshot: { path: string; text: string }[] | undefined;
	let fingerprint: string | undefined;

	return {
		fingerprint() {
			return fingerprint ??= Bun.SHA256.hash(JSON.stringify([slang?.version, files.map(file =>
				[file.path, Filesystem.contentHash(file.source)])]), "hex");
		},
		compile(source: string) {
			if (!slang) throw new Error(t(text.theSlangCompilerIsNotInitialized));
			const path = sources.get(source);
			if (!path) throw new Error(t(text.theShaderSourceFileIsOutsideTheProjectSAssetsFolder));
			snapshot ??= files.map(file => ({
				path: root + "/" + file.path, text: Filesystem.readText(file.source),
			}));
			const virtualPath = root + "/" + path;
			const entries = slang.compile({
				sources: snapshot, path: virtualPath, formats: editorShaderTargets,
				searchPaths: [parentPath(virtualPath), root + "/Assets"],
			}).map(entry => ({
				name: entry.name,
				outputs: entry.outputs.map(output => ({ ...output, code: output.code.toBytes().toBase64() })),
			}));
			return { version: 1, compiler: slang.version, entries };
		},
	};
}
