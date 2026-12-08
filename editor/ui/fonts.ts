const { loadFont } = globalThis.__vibeUI;

function first(family: string, paths: string[]) {
	for (const path of paths) if (loadFont(family, path)) return;
}

export function loadUiFonts() {
	loadFont("icons", app.editorAsset("fonts/fa-solid-900.ttf"));
	first("ui", [
		"fonts/ui.ttf",
		"/System/Library/Fonts/Supplemental/Arial.ttf",
		"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "C:/Windows/Fonts/segoeui.ttf",
	]);
	first("ui", [
		"/System/Library/Fonts/Hiragino Sans GB.ttc",
		"/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", "C:/Windows/Fonts/msyh.ttc",
	]);
}
