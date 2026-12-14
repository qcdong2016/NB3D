import { dirname, join } from "node:path";

let assetsDirectory = "";
let bindingsFile = "";

export function setEditorAssets(directory: string, enginePath: string) {
	assetsDirectory = directory;
	bindingsFile = join(dirname(enginePath), "assets", "project-template", "bind.d.ts");
}

export function editorAsset(path: string) {
	return assetsDirectory + "/" + path;
}

export function editorBindings() {
	return bindingsFile;
}
