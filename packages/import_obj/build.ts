import { vcpkg, type NativePackage } from "../../scripts/native";

export default {
	sources: ["native/ObjImport.cpp"],
	includes: ["native"],
	links: [
		"core",
		vcpkg({ name: "tinyobjloader", targets: "tinyobjloader::tinyobjloader" }),
	],
} satisfies NativePackage;
