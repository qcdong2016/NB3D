import { t } from "../i18n";
import { text } from "../text";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { clearTimeout, setTimeout } from "node:timers";
import type { Element } from "../runtime/nb3d-ui";
import { FloatingWindow } from "../ui/floating-window";
import { consoleEntries, setConsoleEntries, setConsoleOpen, type LogEntry } from "./console-log";

function ConsoleEntry(props: { entry: LogEntry; reveal: (row: Element) => void }) {
	const [expanded, setExpanded] = createSignal(false);
	const lines = props.entry.text.split(/\r?\n/);
	const level = "console-" + props.entry.level;
	let row: Element;
	return <div class="console-entry" ref={(element: Element) => { row = element; }}>
		<button class="console-summary" aria-expanded={expanded() ? "true" : "false"} onClick={() => {
			setExpanded(!expanded());
			if (expanded()) props.reveal(row);
		}}>
			<span class="editor-detail-arrow" aria-hidden="true">{expanded() ? "\uF0D7" : "\uF0DA"}</span>
			<span class={"console-summary-text " + level}>{`[${props.entry.level.toUpperCase()}] ${lines[0]}`}</span>
		</button>
		<Show when={expanded()} fallback={<div style={{ display: "none" }} />}>
			<div class={"console-details " + level}>{props.entry.text}</div>
		</Show>
	</div>;
}

export function ConsoleWindow() {
	let list: Element;
	let followLatest = true;
	createEffect(() => {
		if (!consoleEntries().length || !followLatest) return;
		const timer = setTimeout(() => {
			if (followLatest) list?.scrollTo({ top: list.scrollHeight });
		}, 0);
		onCleanup(() => clearTimeout(timer));
	});
	function reveal(row: Element) {
		followLatest = false;
		const viewport = list.getBoundingClientRect();
		const bounds = row.getBoundingClientRect();
		const offset = Math.min(bounds.bottom - viewport.bottom, bounds.top - viewport.top);
		if (offset > 0) list.scrollTo({ top: list.scrollTop + offset });
	}
	return <FloatingWindow id="editor-console" title={t(text.console)} x={48} y={280} close={() => setConsoleOpen(false)}>
		<div class="row console-toolbar">
			<button disabled={!consoleEntries().length} onClick={() => {
				app.setClipboardText(consoleEntries().map(entry => `[${entry.level}] ${entry.text}`).join("\n"));
			}}>{t(text.copyLog)}</button>
			<button disabled={!consoleEntries().length} onClick={() => {
				followLatest = true;
				setConsoleEntries([]);
			}}>{t(text.clearLog)}</button>
		</div>
		<div id="editor-console-log" class="console-list" role="log" aria-label={t(text.engineAndScriptLogs)}
			ref={(node: Element) => { list = node; }}
			onScroll={() => { followLatest = list.scrollHeight - list.clientHeight - list.scrollTop <= 2; }}>
			<Show when={consoleEntries().length} fallback={<span class="editor-hint">{t(text.noLogsYet)}</span>}>
				<For each={consoleEntries()}>{entry => <ConsoleEntry entry={entry} reveal={reveal} />}</For>
			</Show>
		</div>
	</FloatingWindow>;
}
