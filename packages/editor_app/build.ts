import type { NativePackage } from "../native";

export default {
	sources: ["native/EditorLog.cpp"],
	includes: ["native"],
	links: ["core"],
} satisfies NativePackage;
