import { vcpkg, type NativePackage } from "../../scripts/native";

export default {
	sources: ["native/Audio.cpp"],
	includes: ["native"],
	links: [
		"core",
		vcpkg({ name: "sdl3-mixer", cmake: "SDL3_mixer", targets: "SDL3_mixer::SDL3_mixer-static" }),
	],
} satisfies NativePackage;
