import { parentPath } from "./files";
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
	const mounted: string[] = [];
	const directories = new Set<string>();
	let fingerprint: string | undefined;

	function mount(path: string) {
		if (directories.has(path)) return;
		if (path !== root) mount(parentPath(path));
		slang!.FS.mkdir(path);
		directories.add(path);
	}

	function close() {
		for (const path of mounted.reverse()) slang!.FS.unlink(path);
		for (const path of [...directories].reverse()) slang!.FS.rmdir(path);
	}

	return {
		fingerprint() {
			return fingerprint ??= Bun.SHA256.hash(JSON.stringify([slang?.version, files.map(file =>
				[file.path, Filesystem.contentHash(file.source)])]), "hex");
		},
		compile(source: string) {
			if (!slang) throw new Error("缺少 Slang WASM，请构建 slang-wasm 目标");
			const path = sources.get(source);
			if (!path) throw new Error("Shader 源文件不在项目 Assets 中");
			if (!directories.size) {
				for (const file of files) {
					const destination = root + "/" + file.path;
					mount(parentPath(destination));
					slang.FS.writeFile(destination, Filesystem.readText(file.source));
					mounted.push(destination);
				}
			}
			const virtualPath = root + "/" + path;
			const entries = slang.compile({
				text: Filesystem.readText(source), path: virtualPath, formats: editorShaderTargets,
				searchPaths: [parentPath(virtualPath), root + "/Assets"],
			}).map(entry => ({
				name: entry.name,
				outputs: entry.outputs.map(output => ({ ...output, code: output.code.toBase64() })),
			}));
			return { version: 1, compiler: slang.version, entries };
		},
		close,
	};
}
