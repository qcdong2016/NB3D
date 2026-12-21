import { t } from "../i18n";
import { text } from "../text";
import { isRecord } from "../assets/files";

export function expect(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

export function record(value: unknown, label: string) {
	expect(isRecord(value), t(text.invalidRecord, { label }));
	return value;
}

export function list(value: unknown, length?: number): unknown[] {
	expect(Array.isArray(value) && (length === undefined || value.length === length), t(text.invalidArrayOrArrayLength));
	return value;
}

export function number(value: unknown) {
	expect(typeof value === "number" && Number.isFinite(value), t(text.invalidNumber));
	return value;
}

export function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) {
	const n = number(value);
	expect(Number.isSafeInteger(n) && n >= min && n <= max, t(text.integerOutOfRange));
	return n;
}

export function string(value: unknown) {
	expect(typeof value === "string", t(text.invalidTextValue));
	return value;
}

export function color(value: unknown) {
	const [r, g, b, a] = list(value, 4).map(number);
	return new Color(r, g, b, a);
}
