import type { NativePackage } from "../../scripts/native";

export default {
	sources: [
		"native/TerrainData.cpp",
		"native/Terrain.cpp",
		"native/TerrainVegetation.cpp"
	],
	includes: ["native"],
	links: ["core"],
} satisfies NativePackage;
