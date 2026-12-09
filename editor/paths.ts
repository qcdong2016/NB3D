let assetsDirectory = "";

export function setEditorAssets(directory: string) {
	assetsDirectory = directory;
}

export function editorAsset(path: string) {
	return assetsDirectory + "/" + path;
}
