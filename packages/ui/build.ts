import { vcpkg, type NativePackage } from "../../scripts/native";

export default {
	sources: [
		"native/FontAtlas.cpp",
		"native/GpuPainter.cpp",
		"native/RenderBatcher.cpp",
		"native/ScrollBox.cpp",
		"native/StyleSheet.cpp",
		"native/TextField.cpp",
		"native/TextLayout.cpp",
		"native/Ui.cpp",
		"native/UiJs.cpp",
		"native/UiPipeline.cpp",
	],
	includes: ["native"],
	links: [
		"core",
		vcpkg({ name: "yoga", targets: "yoga::yogacore" }),
		vcpkg({ name: "freetype", cmake: "Freetype", targets: "Freetype::Freetype" }),
	],
} satisfies NativePackage;
