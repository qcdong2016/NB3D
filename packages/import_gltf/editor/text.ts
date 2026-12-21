import type { Message } from "../../editor_app/editor/i18n";

export const text = {
	invalidGltf: {
		cn: "glTF 文件或导入数据无效",
		en: "Invalid glTF file or import data",
	},
	unsupportedGltfDependencyPath: {
		cn: "glTF 的缓冲和贴图文件必须位于模型目录内",
		en: "glTF buffers and textures must be inside the model directory",
	},
} satisfies Record<string, Message>;
