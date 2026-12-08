import { render } from "./renderer";
import { editor, EditorOverlayHost, EditorView, editorStyles } from "./index";
import { on } from "./event";
import { WindowLayer } from "./ui/floating-window";
import { loadUiFonts } from "./ui/fonts";
import baseStyles from "./ui/base.uss?raw";

const { document, setStyleSheet } = globalThis.__vibeUI;
loadUiFonts();
setStyleSheet(baseStyles + "\n" + editorStyles);
editor.start();
on("onScenePrepare", (width, height) => editor.prepare(width, height));
render(() => <div class="screen"><EditorView /><WindowLayer /><EditorOverlayHost /></div>, document.body);
