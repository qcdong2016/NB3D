function isIdent(char: string) {
	return char >= "A" && char <= "Z" || char >= "a" && char <= "z" || char >= "0" && char <= "9" || char === "_";
}

function skipString(source: string, index: number) {
	const quote = source[index];
	for (let i = index + 1; i < source.length; i++) {
		if (source[i] === "\\") {
			i++;
			continue;
		}
		if (source[i] === quote) return i + 1;
	}
	return source.length;
}

function skipComment(source: string, index: number) {
	if (source.startsWith("//", index)) {
		const end = source.indexOf("\n", index);
		return end < 0 ? source.length : end;
	}
	const end = source.indexOf("*/", index + 2);
	return end < 0 ? source.length : end + 2;
}

function skipSpace(source: string, index: number) {
	while (index < source.length) {
		if (source[index] === " " || source[index] === "\t" || source[index] === "\n" || source[index] === "\r") {
			index++;
			continue;
		}
		if (source.startsWith("//", index) || source.startsWith("/*", index)) {
			index = skipComment(source, index);
			continue;
		}
		break;
	}
	return index;
}

function keyword(source: string, index: number, word: string) {
	if (!source.startsWith(word, index)) return 0;
	const before = index > 0 ? source[index - 1] : "";
	const after = source[index + word.length] ?? "";
	if (before && isIdent(before) || after && isIdent(after)) return 0;
	return index + word.length;
}

function readName(source: string, index: number) {
	let end = index;
	while (end < source.length && isIdent(source[end])) end++;
	return source.slice(index, end);
}

function callEnd(source: string, open: number) {
	let depth = 0;
	for (let i = open; i < source.length; i++) {
		const char = source[i];
		if (char === "'" || char === '"' || char === "`") {
			i = skipString(source, i) - 1;
			continue;
		}
		if (source.startsWith("//", i) || source.startsWith("/*", i)) {
			i = skipComment(source, i) - 1;
			continue;
		}
		if (char === "(") depth++;
		else if (char === ")") {
			depth--;
			if (depth === 0) return i + 1;
		}
	}
	throw new Error("@VibeMenu 参数没有结束");
}

export function rewriteVibeMenu(source: string) {
	let out = "";
	let depth = 0;
	const classes: { name: string; depth: number }[] = [];
	let pending = "";
	const registrations: string[] = [];
	for (let i = 0; i < source.length;) {
		const char = source[i];
		if (char === "'" || char === '"' || char === "`") {
			const end = skipString(source, i);
			out += source.slice(i, end);
			i = end;
			continue;
		}
		if (source.startsWith("//", i) || source.startsWith("/*", i)) {
			const end = skipComment(source, i);
			out += source.slice(i, end);
			i = end;
			continue;
		}
		const classAt = keyword(source, i, "class");
		if (classAt) {
			const nameAt = skipSpace(source, classAt);
			const name = readName(source, nameAt);
			pending = name;
			out += source.slice(i, name ? nameAt + name.length : classAt);
			i = name ? nameAt + name.length : classAt;
			continue;
		}
		if (source.startsWith("@VibeMenu", i) && (i === 0 || !isIdent(source[i - 1]))) {
			const argsAt = skipSpace(source, i + "@VibeMenu".length);
			if (source[argsAt] !== "(") {
				out += source[i++];
				continue;
			}
			const end = callEnd(source, argsAt);
			const staticAt = keyword(source, skipSpace(source, end), "static");
			if (!staticAt) throw new Error("@VibeMenu 只能注册静态方法");
			const nameAt = skipSpace(source, staticAt);
			const method = readName(source, nameAt);
			if (!method) throw new Error("@VibeMenu 缺少方法名");
			const owner = classes.at(-1)?.name || pending;
			if (!owner) throw new Error("@VibeMenu 需要具名类");
			registrations.push(`VibeMenu(${source.slice(argsAt + 1, end - 1)})(${owner}.${method});`);
			i = end;
			continue;
		}
		if (char === "{") {
			depth++;
			if (pending) {
				classes.push({ name: pending, depth });
				pending = "";
			}
		} else if (char === "}") {
			if (classes.at(-1)?.depth === depth) classes.pop();
			depth--;
		}
		out += char;
		i++;
	}
	if (registrations.length) out += "\n" + registrations.join("\n") + "\n";
	return out;
}
