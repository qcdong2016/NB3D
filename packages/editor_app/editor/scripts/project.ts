import { editorAsset } from "../runtime/paths";

export const scriptProjectFiles = ["package.json", "tsconfig.json", "nb3d-script.d.ts", "vite.config.mjs", "solid.mjs", "bind.d.ts"];
export const scriptTemplateFile = (name: string): string => editorAsset("project-template/" + name);
export const scriptConfigFiles = [...scriptProjectFiles, "bun.lock"];

export function isScriptInput(path: string) {
	return /\.(?:[cm]?[jt]sx?|json)$/i.test(path);
}
