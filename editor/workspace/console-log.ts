import { createSignal } from "solid-js";

export type LogLevel = "trace" | "debug" | "info" | "warning" | "error" | "critical";
export interface LogEntry { level: LogLevel; text: string }

const levels: readonly string[] = ["trace", "debug", "info", "warning", "error", "critical"];
export const [consoleOpen, setConsoleOpen] = createSignal(true);
export const [consoleEntries, setConsoleEntries] = createSignal<readonly LogEntry[]>([]);

function append(entries: readonly LogEntry[]) {
	if (entries.length) setConsoleEntries(current => [...current, ...entries].slice(-500));
}

export function logEditor(level: LogLevel, source: string, message: string) {
	const plain = message.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").trimEnd();
	if (!plain) return;
	const time = new Date().toLocaleTimeString("en-GB", { hour12: false });
	if (level === "error" || level === "critical") console.error(`[${source}] ${plain}`);
	append([{ level, text: `[${time}] [${source}] ${plain}` }]);
}

export function drainEngineLog() {
	append(EditorLog.drain().map(line => {
		const separator = line.indexOf("\t");
		const level = line.slice(0, separator);
		return { level: levels.includes(level) ? level as LogLevel : "info", text: line.slice(separator + 1).trimEnd() };
	}));
}
