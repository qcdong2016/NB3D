import { vcpkg, type NativePackage } from "../native";

export default {
	sources: ["native/Physics.cpp", "native/SurfaceCollider.cpp"],
	includes: ["native"],
	links: [
		"core",
		"terrain",
		vcpkg({ name: "joltphysics", cmake: "Jolt", targets: "Jolt::Jolt" }),
	],
} satisfies NativePackage;
