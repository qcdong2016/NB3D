import type { NativePackage } from "../../scripts/native";

export default {
	sources: ["native/EditorLog.cpp"],
	includes: ["native"],
	links: [
		"core", "ui", "audio", "particles", "terrain", "physics", "navigation",
		"import_gltf", "import_obj", "import_slang",
	],
} satisfies NativePackage;
