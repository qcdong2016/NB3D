import type { Message } from "../../editor_app/editor/i18n";

export const text = {
	invalidParameter: {
		cn: "参数声明无效，最多支持 16 个浮点参数和 4 张贴图，名称必须唯一",
		en: "Invalid parameter declaration, expected up to 16 floats and 4 textures with unique names",
	},
	couldNotWriteTheShaderImportCache: {
		cn: "无法写入 shader 导入缓存",
		en: "Could not write the shader import cache",
	},
	missingShaderData: {
		cn: "Slang 未返回着色器数据",
		en: "Slang did not return shader data",
	},
	theShaderSourceFileIsOutsideTheProjectSAssetsFolder: {
		cn: "Shader 源文件不在项目 Assets 中",
		en: "The shader source file is outside the project's Assets folder",
	},
	theSlangCompilerIsNotInitialized: {
		cn: "Slang 编译器尚未初始化",
		en: "The Slang compiler is not initialized",
	},
} satisfies Record<string, Message>;
