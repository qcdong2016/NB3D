import { vcpkg, type NativePackage } from "../native";

export default {
	sources: ["native/Navigation.cpp"],
	includes: ["native"],
	links: [
		"core",
		"physics",
		"terrain",
		vcpkg({
			name: "recastnavigation",
			targets: ["RecastNavigation::Recast", "RecastNavigation::Detour"],
		}),
	],
} satisfies NativePackage;
