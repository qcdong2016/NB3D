import type { NativePackage } from "../../scripts/native";

export default {
	sources: ["native/EditorLog.cpp"],
	includes: ["native"],
	links: ["core"],
} satisfies NativePackage;
