import { identifier, split, tokenize, type Token } from "./scan";

export interface Reference {
	module: string;
	name: string;
	typeOnly?: boolean;
}

export interface Decorator {
	name: string;
	arguments: Token[][];
	token: Token;
}

export interface ClassDeclaration {
	name: string;
	token: Token;
	base?: string;
	body: Token[];
	decorators: Decorator[];
}

export function qualifiedName(tokens: Token[]) {
	const name = tokens.map(token => token.text).join("");
	return tokens.length === 1 && identifier.test(name) ||
		tokens.length === 3 && tokens[1].text === "." && identifier.test(tokens[0].text) && identifier.test(tokens[2].text)
		? name : undefined;
}

export function stringLiteral(text: string) {
	const quote = text[0];
	if (!['"', "'", "`"].includes(quote) || text.at(-1) !== quote || text.length < 2) return;
	const body = text.slice(1, -1);
	if (quote === "`" && /(?:^|[^\\])(?:\\\\)*\$\{/.test(body)) return;
	const escapes: Record<string, string> = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "0": "\0" };
	return body.replace(/\\(u\{[\da-fA-F]+\}|u[\da-fA-F]{4}|x[\da-fA-F]{2}|\r\n|[\s\S])/g, (_, escaped: string) => {
		if (escaped === "\n" || escaped === "\r" || escaped === "\r\n") return "";
		if (escaped.length > 1) {
			const digits = escaped[1] === "{" ? escaped.slice(2, -1) : escaped.slice(1);
			return String.fromCodePoint(Number.parseInt(digits, 16));
		}
		return escapes[escaped] ?? escaped;
	});
}

export function readDecorator(tokens: Token[], start: number) {
	let end = start + 2;
	if (tokens[end]?.text === ".") end += 2;
	const name = qualifiedName(tokens.slice(start + 1, end));
	const args = tokens[end]?.text === "(" ? tokens[end++].children : undefined;
	return { end, decorator: name ? { name, arguments: split(args ?? [], ","), token: tokens[start] } : undefined };
}

export function endOfExpression(source: string, tokens: Token[], start: number, delimiters = /^[,;@]$/) {
	let end = start;
	const continuation = /^(?:[.=?:+*/%&|^<>!-]|as|satisfies|extends|instanceof|in)$/;
	while (end < tokens.length && !delimiters.test(tokens[end].text)) {
		if (end > start) {
			const previous = tokens[end - 1];
			const token = tokens[end];
			const gap = source.slice(previous.end, token.offset);
			if (!continuation.test(previous.text) && !continuation.test(token.text) &&
				token.text !== "(" && token.text !== "[" && /[\r\n]/.test(gap)) break;
		}
		end++;
	}
	return end;
}

export function scanModule(path: string, hash: string, guid: string | undefined, source: string) {
	const tokens = tokenize(source);
	const classes = new Map<string, ClassDeclaration>();
	const imports = new Map<string, Reference>();
	const exports = new Map<string, string | Reference>();
	const reexports: string[] = [];
	const constants = new Map<string, Token[]>();
	const locals = new Set<string>();
	let decorators: Decorator[] = [];
	let exported = false;
	let defaultExport = false;
	for (let i = 0; i < tokens.length;) {
		const token = tokens[i++];
		if (token.text === "@") {
			const result = readDecorator(tokens, i - 1);
			if (result.decorator) decorators.push(result.decorator);
			i = result.end;
			continue;
		}
		if (token.text === "export" || (exported && token.text === "default") || token.text === "abstract") {
			if (token.text === "export") exported = true;
			if (token.text === "default") defaultExport = true;
			continue;
		}
		if (token.text === "class") {
			const name = identifier.test(tokens[i]?.text ?? "") && tokens[i].text !== "extends" ? tokens[i++].text : "default";
			let cursor = i;
			let angle = 0;
			while (cursor < tokens.length) {
				const text = tokens[cursor].text;
				if (!angle && (text === "extends" || text === "implements" || text === "{")) break;
				if (text === "<") angle++;
				if (text === ">") angle--;
				cursor++;
			}
			let base: string | undefined;
			if (tokens[cursor]?.text === "extends") {
				let end = cursor + 2;
				if (tokens[end]?.text === ".") end += 2;
				base = qualifiedName(tokens.slice(cursor + 1, end));
				if (tokens[end]?.text === "(") base = undefined;
				cursor = end;
			}
			angle = 0;
			while (cursor < tokens.length) {
				const text = tokens[cursor].text;
				if (!angle && text === "{") break;
				if (text === "<") angle++;
				if (text === ">") angle--;
				cursor++;
			}
			const body = tokens[cursor]?.children;
			if (body) {
				classes.set(name, { name, token, base, body, decorators });
				locals.add(name);
				if (exported) exports.set(defaultExport ? "default" : name, name);
			}
			i = cursor + 1;
		} else if (token.text === "import" || (exported && (token.text === "{" || token.text === "*"))) {
			const isImport = token.text === "import";
			const typeOnly = isImport && tokens[i]?.text === "type" && tokens[i + 1]?.text !== "from";
			if (typeOnly) i++;
			if (isImport && (tokens[i]?.text === "(" || tokens[i]?.text === ".")) continue;
			const bindings = isImport ? tokens.slice(i) : tokens.slice(i - 1);
			const from = bindings.findIndex((item, index) => index < 5 && item.text === "from");
			const specifier = from >= 0 ? stringLiteral(bindings[from + 1]?.text ?? "") : undefined;
			const names = bindings[0]?.text === "{" ? bindings[0].children : isImport ? bindings[2]?.children : undefined;
			if (isImport && specifier && identifier.test(bindings[0]?.text ?? "")) {
				imports.set(bindings[0].text, { module: specifier, name: "default", typeOnly });
			}
			const star = bindings[0]?.text === "*" ? 0 : bindings[2]?.text === "*" ? 2 : -1;
			if (star >= 0 && specifier) {
				if (bindings[star + 1]?.text === "as") {
					const name = bindings[star + 2].text;
					(isImport ? imports : exports).set(name, { module: specifier, name: "*", typeOnly });
				} else if (!isImport) reexports.push(specifier);
			}
			if (names) for (const item of split(names, ",")) {
				const groupTypeOnly = item[0]?.text === "type" && item.length >= 2 && item[1].text !== "as";
				const name = item[groupTypeOnly ? 1 : 0]?.text;
				const alias = item[groupTypeOnly ? 3 : 2]?.text ?? name;
				if (name && alias && (specifier || !isImport)) {
					const reference = specifier && { module: specifier, name, typeOnly: typeOnly || groupTypeOnly };
					if (isImport && reference) imports.set(alias, reference);
					if (!isImport && !groupTypeOnly) exports.set(alias, reference || name);
				}
			}
			if (specifier) i += from + (isImport ? 2 : 1);
		} else if (token.text === "const" || token.text === "let" || token.text === "var" || token.text === "function") {
			while (identifier.test(tokens[i]?.text ?? "")) {
				const name = tokens[i++].text;
				locals.add(name);
				if (exported) exports.set(name, name);
				if (token.text === "function") break;
				const end = endOfExpression(source, tokens, i);
				const assignment = tokens.slice(i, end).findIndex(item => item.text === "=");
				if (token.text === "const" && assignment >= 0) constants.set(name, tokens.slice(i + assignment + 1, end));
				i = end;
				if (tokens[i]?.text !== ",") break;
				i++;
			}
		}
		decorators = [];
		exported = false;
		defaultExport = false;
	}
	return { path, hash, guid, source, classes, imports, exports, reexports, constants, locals };
}

export type ScriptModule = ReturnType<typeof scanModule>;
