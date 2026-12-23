import { vcpkg, type NativePackage } from "../../scripts/native";

export default {
	sources: ["native/GltfImport.cpp"],
	includes: ["native"],
	links: [
		"core",
		vcpkg({ name: "tinygltf", header: "tiny_gltf.h" }),
	],
} satisfies NativePackage;
