import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createSignal } from "solid-js";
import { text } from "../text";

export type Message = Readonly<{ cn: string; en: string }>;
export type Locale = "zh-CN" | "en";

const settingsDirectory = join(homedir(), ".nb3d");
const languageFile = join(settingsDirectory, "language");

function initialLocale(): Locale {
	try {
		if (readFileSync(languageFile, "utf8").trim() === "en") return "en";
	} catch {
		// The preference file may not exist on first launch.
	}
	return "zh-CN";
}

const [locale, updateLocale] = createSignal<Locale>(initialLocale());
export { locale };

export function t(message: Message, params?: Record<string, string | number | boolean>) {
	const template = locale() === "en" ? message.en : message.cn;
	return params ? template.replace(/{{\s*([^{}\s]+)\s*}}/g,
		(match, name: string) => Object.hasOwn(params, name) ? String(params[name]) : match) : template;
}

export function setLocale(value: Locale) {
	updateLocale(value);
	try {
		mkdirSync(settingsDirectory, { recursive: true });
		writeFileSync(languageFile, value);
	} catch (error) {
		console.warn(t(text.saveLanguageFailed), error);
	}
}
