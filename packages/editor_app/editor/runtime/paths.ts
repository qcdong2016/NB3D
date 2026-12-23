let assetsDirectory = "";

export function setEditorAssets(directory: string): void {
	assetsDirectory = directory;
}

export function editorAsset(path: string): string {
	return assetsDirectory + "/" + path;
}
