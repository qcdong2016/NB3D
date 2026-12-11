import { resolveTemplate, translator } from "@solid-primitives/i18n";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createSignal } from "solid-js";
import messages from "./messages.json";

type Message = (typeof messages)[number];
export type MessageKey = Message["key"];
export type Locale = Exclude<keyof Message, "key">;

function dictionary(language: Locale) {
	return Object.fromEntries(messages.map(message => [message.key, message[language]]));
}

const dictionaries = { "zh-CN": dictionary("zh-CN"), en: dictionary("en") };

const settingsDirectory = join(homedir(), ".vibe");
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
export const t = translator(() => dictionaries[locale()], resolveTemplate);

export function setLocale(value: Locale) {
	updateLocale(value);
	try {
		mkdirSync(settingsDirectory, { recursive: true });
		writeFileSync(languageFile, value);
	} catch (error) {
		console.warn(t("saveLanguageFailed"), error);
	}
}
