export const editorShaderTargets = ["spirv", "metal"] as const;
export type SlangTarget = typeof editorShaderTargets[number] | "hlsl";

export interface ShaderMacro {
	name: string;
	value: string;
}

interface ShaderParameter {
	stage?: string;
	type: { kind: string; baseShape?: string; access?: string };
}

interface ShaderReflection {
	parameters: ShaderParameter[];
	entryPoints: { stage: string; parameters: ShaderParameter[] }[];
}

interface Handle {
	[Symbol.dispose](): void;
}

interface Component {
	link(): Component | null;
	getEntryPointCodeBlob(entry: number, target: number): Uint8Array | undefined;
	getLayout(target: number): { toJsonObject(): ShaderReflection } | null;
}

interface EntryPoint extends Component {
	getName(): string;
}

interface Module extends Component {
	findEntryPointByName(name: string): EntryPoint | null;
	getDefinedEntryPointCount(): number;
	getDefinedEntryPoint(index: number): EntryPoint | null;
}

interface Session extends Handle {
	loadModuleFromSource(text: string, name: string, path: string): Module | null;
	createCompositeComponentType(components: Component[]): Component | null;
}

interface SlangFileSystem {
	mkdir(path: string): void;
	rmdir(path: string): void;
	writeFile(path: string, text: string): void;
	unlink(path: string): void;
}

interface GlobalSession extends Handle {
	findProfile(name: string): number;
	createSession(options: {
		targets: { format: number; profile?: number }[];
		defaultMatrixLayoutMode: number;
		searchPaths: readonly string[];
		preprocessorMacros?: readonly ShaderMacro[];
	}): Session | null;
}

interface Slang {
	FS: SlangFileSystem;
	createGlobalSession(): GlobalSession | null;
	getCompileTargets(): { name: string; value: number }[];
	getLastError(): { message: string };
	getVersionString(): string;
}

declare const Bun: { file(path: string): { exists(): Promise<boolean> } };

export async function loadSlang(directory: string) {
	const entry = directory + "/slang-wasm.mjs";
	if (!await Bun.file(entry).exists()) return;
	const { default: initialize } = await import(/* @vite-ignore */ entry) as { default: () => Promise<Slang> };
	const slang = await initialize();
	const global = requireResult(slang, slang.createGlobalSession(), "无法初始化 Slang");
	return {
		FS: slang.FS,
		version: slang.getVersionString(),
		compile: (options: CompileOptions) => compileSlang(slang, global, options),
		[Symbol.dispose]: () => global[Symbol.dispose](),
	};
}

function requireResult<T>(slang: Slang, value: T | null | undefined, action: string): T {
	if (value !== null && value !== undefined) return value;
	throw new Error(slang.getLastError().message.trim() || action);
}

export type SlangCompiler = NonNullable<Awaited<ReturnType<typeof loadSlang>>>;

interface CompileOptions {
	text: string;
	path: string;
	searchPaths: readonly string[];
	formats: readonly SlangTarget[];
	entry?: string;
	macros?: readonly ShaderMacro[];
}

function compileSlang(slang: Slang, global: GlobalSession, options: CompileOptions) {
	const { path, text, searchPaths, formats, macros } = options;
	const supported = new Map(slang.getCompileTargets().map(target => [target.name, target.value]));
	const targets = formats.map(format => {
		const value = supported.get(format.toUpperCase());
		if (value === undefined) throw new Error("Slang WASM 不支持编译目标 " + format);
		return format === "spirv" ? { format: value, profile: global.findProfile("spirv_1_3") } : { format: value };
	});
	using session = requireResult(slang, global.createSession({
		targets,
		defaultMatrixLayoutMode: 2, // SLANG_MATRIX_LAYOUT_COLUMN_MAJOR
		searchPaths,
		preprocessorMacros: macros,
	}), "无法创建 Slang 编译会话");
	// Slang owns components and reflection through the session.
	const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.slang$/i, "");
	const module = requireResult(slang, session.loadModuleFromSource(text, name, path), "无法加载 Slang 源文件");
	const entries = options.entry
		? [requireResult(slang, module.findEntryPointByName(options.entry), "无法读取 shader 入口 " + options.entry)]
		: Array.from({ length: module.getDefinedEntryPointCount() }, (_, index) =>
			requireResult(slang, module.getDefinedEntryPoint(index), "无法读取 shader 入口"));

	return entries.map(entry => {
		const name = entry.getName();
		const program = requireResult(slang, session.createCompositeComponentType([module, entry]), "无法组合 shader 模块");
		const linked = requireResult(slang, program.link(), "无法链接 shader " + name);
		const outputs = formats.map((format, target) => {
			const bytes = requireResult(slang, linked.getEntryPointCodeBlob(0, target), "无法生成 " + format + " shader");
			if (!bytes.length) throw new Error("Slang 生成了空 shader " + name);
			const code = bytes.slice();
			const layout = requireResult(slang, linked.getLayout(target), "无法读取 shader 的反射数据");
			const reflection = requireResult(slang, layout.toJsonObject(), "无法读取 shader 的反射数据");
			return { format, code, reflection };
		});
		return { name, outputs };
	});
}
