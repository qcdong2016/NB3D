export interface Token {
	text: string;
	offset: number;
	end: number;
	children?: Token[];
}

const word = /[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/uy;
const number = /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?[\d_]+)?)(?:n)?/y;
const whitespace = /(?:\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)+/y;
const quoted = /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/y;
const regex = /\/(?:\\[^\r\n]|\[(?:\\[^\r\n]|[^\]\\\r\n])*\]|[^/\\[\r\n])+\/[a-z]*/y;
const closing: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const expressionStart = /^(?:[=(:,;!&|?+*%~^<>-]|return|throw|yield|await|case|void|typeof|delete|in|of)$/;
const control = /^(?:if|while|for|with|switch|catch)$/;
const punctuation = /=>|\?\.|\+\+|--|\.{3}|[\s\S]/y;

export const identifier = /^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u;

export function tokenize(source: string) {
	let offset = 0;
	function match(pattern: RegExp) {
		pattern.lastIndex = offset;
		const value = pattern.exec(source)?.[0];
		if (value) offset += value.length;
		return value;
	}
	function template() {
		offset++;
		while (offset < source.length) {
			const char = source[offset++];
			if (char === "`") return;
			if (char === "\\") offset++;
			else if (char === "$" && source[offset] === "{") {
				offset++;
				group("}");
			}
		}
	}
	function group(end = ""): Token[] {
		const tokens: Token[] = [];
		while (offset < source.length) {
			if (match(whitespace)) continue;
			const start = offset;
			const char = source[offset];
			if (char === end) { offset++; break; }
			if (Object.hasOwn(closing, char)) {
				offset++;
				const children = group(closing[char]);
				tokens.push({ text: char, offset: start, end: offset, children });
				continue;
			}
			if (char === "`") {
				template();
				tokens.push({ text: source.slice(start, offset), offset: start, end: offset });
				continue;
			}
			const last = tokens.at(-1)?.text;
			const before = tokens.at(-2)?.text ?? "";
			const regexAllowed = !last || expressionStart.test(last) || (last === "(" && control.test(before)) || last === "=>";
			const text = match(quoted) ?? match(word) ?? match(number) ??
				(char === "/" && regexAllowed ? match(regex) : undefined) ?? match(punctuation)!;
			tokens.push({ text, offset: start, end: offset });
		}
		return tokens;
	}
	return group();
}

export function split(tokens: Token[], separator: string) {
	const parts: Token[][] = [[]];
	for (const token of tokens) {
		if (token.text === separator) parts.push([]);
		else parts.at(-1)!.push(token);
	}
	if (!parts.at(-1)!.length) parts.pop();
	return parts;
}
