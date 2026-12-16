import type { Message } from "../../core/editor/i18n";

export const text = {
	editorUsage: {
		cn: "用法: [--frames 帧数] [--project 项目目录]",
		en: "Usage: [--frames count] [--project directory]",
	},
	openEditorAssetsFailed: {
		cn: "无法打开编辑器资源目录",
		en: "Could not open the editor asset directory",
	},
	registerBuiltinShadersFailed: {
		cn: "无法提交编译后的内置 shader",
		en: "Could not register the compiled built-in shaders",
	},
	resolveProjectPathFailed: {
		cn: "无法解析项目路径",
		en: "Could not resolve the project path",
	},
} satisfies Record<string, Message>;
