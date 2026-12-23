import { vcpkg, type NativePackage } from "../native";

export default {
	sources: ["native/EditorSlang.cpp"],
	includes: ["native"],
	links: [
		"core",
		vcpkg({ name: "shader-slang", cmake: "slang", targets: "slang::slang" }),
	],
} satisfies NativePackage;
