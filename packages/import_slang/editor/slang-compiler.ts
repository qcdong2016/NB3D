import { t } from "../../editor_app/editor/i18n";
import { text } from "./text";
export const editorShaderTargets = ["spirv", "metal"] as const;
export type SlangTarget = typeof editorShaderTargets[number] | "dxil" | "dxbc";

interface ShaderParameter {
	stage?: string;
	binding?: { space?: number };
	type: { kind: string; baseShape?: string; access?: string };
}

interface ShaderReflection {
	parameters: ShaderParameter[];
	entryPoints: { stage: string; parameters: ShaderParameter[] }[];
}

interface CompileOptions {
	path: string;
	sources: readonly { path: string; text: string }[];
	searchPaths: readonly string[];
	formats: readonly SlangTarget[];
	entry?: string;
	macros?: readonly { name: string; value: string }[];
}

interface EditorSupport {
	Buffer: typeof Buffer;
	EditorSlang: typeof EditorSlang;
}

export function loadSlang(addon: EditorSupport) {
	return {
		version: addon.EditorSlang.version(),
		compile(options: CompileOptions) {
			const request = new addon.Buffer();
			const macros = options.macros ?? [];
			request.writeString(options.path);
			request.writeString(options.entry ?? "");
			for (const list of [options.searchPaths, options.formats]) {
				request.writeVarint(list.length);
				for (const value of list) request.writeString(value);
			}
			request.writeVarint(options.sources.length);
			for (const { path, text } of options.sources) {
				request.writeString(path);
				request.writeString(text);
			}
			request.writeVarint(macros.length);
			for (const { name, value } of macros) {
				request.writeString(name);
				request.writeString(value);
			}
			const output = addon.EditorSlang.compile(request);
			if (!output) throw new Error(t(text.missingShaderData));
			return Array.from({ length: output.readVarint() }, () => ({
				name: output.readString(),
				outputs: Array.from({ length: output.readVarint() }, () => ({
					format: output.readString() as SlangTarget,
					code: output.readBytes()!,
					reflection: JSON.parse(output.readString()) as ShaderReflection,
				})),
			}));
		},
	};
}

export type SlangCompiler = ReturnType<typeof loadSlang>;
