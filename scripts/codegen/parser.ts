import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, sep } from "node:path";

export type Meta = { key: string; value: string };
export type Param = { name: string; type: string; def?: string; optional?: boolean };
export type Fn = { name: string; ret: string; params: Param[]; isStatic: boolean; script: Meta[]; meta: Meta[]; editor: Meta[] };
export type Prop = { name: string; type: string; flags: string[]; meta: Meta[]; count: number };
export type EnumDef = { name: string; size: number; values: { name: string; value: number }[] };
export type Klass = {
	name: string;
	superName: string;
	ns: string;
	kind: "class" | "struct";
	line: number;
	fns: Fn[];
	props: Prop[];
	meta: Meta[];
	fileId: string;
};
export type Header = { path: string; include: string; fileId: string; classes: Klass[]; enums: EnumDef[] };

/** NB3DFunction({ ... }) */
export interface NB3DFunctionSpec {
	/** 仅有注解、没有 C++ 声明时，指定脚本方法名和返回类型 */
	Name?: string;
	Return?: string;
	/** 模板基类。JS 传入该类的构造函数 */
	Type?: string;
	/** 用默认构造创建，再交给调用处 */
	New?: boolean;
	/** 代替成员调用的表达式。self 为当前对象，参数为 a0、a1…，模板类型写 @type */
	Call?: string;
	/** 调用前插入的 C++ 语句 */
	Pre?: string;
	/** 返回的 std::pair 拆成的字段名，逗号分隔 */
	Keys?: string;
}

/** NB3DClass({ ... }) */
export interface NB3DClassSpec {
	Constructible?: boolean;
	EditorHidden?: boolean;
	Group?: string;
	Singleton?: boolean;
	Value?: boolean;
}

/** NB3DProperty({ ... }) */
export interface NB3DPropertySpec {
	EditAnywhere?: boolean;
	Range?: [number, number];
	Step?: number;
	/** 没有后接字段时的属性名 */
	Name?: string;
	/** 没有后接字段时的类型 */
	Type?: string;
	/** getter 成员函数名 */
	Get?: string;
	/** setter 成员函数名 */
	Set?: string;
	/** getter 表达式，有则不用 Get */
	GetCall?: string;
	/** setter 表达式，有则不用 Set */
	SetCall?: string;
	/** getter 前插入的语句 */
	GetPre?: string;
	/** setter 前插入的语句 */
	SetPre?: string;
	/** self 允许为空 */
	Nullable?: boolean;
	/** 返回的 std::pair 拆成的字段名，逗号分隔 */
	Keys?: string;
	/** 脚本侧类型标成可选 */
	Optional?: boolean;
	/** 仅生成脚本访问器，不生成按字段偏移访问的反射项 */
	ScriptOnly?: boolean;
	/** 缺省值，用于值类型构造 */
	Default?: string;
}

function walk(dir: string, acc: string[]) {
	for (const name of readdirSync(dir)) {
		if (name === "build" || name === "build-rmlui" || name.startsWith(".")) continue;
		const p = join(dir, name);
		const st = statSync(p);
		if (st.isDirectory()) walk(p, acc);
		else if ((name.endsWith(".h") || name.endsWith(".hpp")) && !name.endsWith(".generated.h")) acc.push(p);
	}
}

type Tok = { t: string; line: number; at: number };

function lex(src: string): Tok[] {
	const out: Tok[] = [];
	let i = 0;
	let line = 1;
	const push = (t: string, at: number) => out.push({ t, line, at });
	while (i < src.length) {
		const c = src[i];
		if (c === "\n") {
			line++;
			i++;
			continue;
		}
		if (c === " " || c === "\t" || c === "\r") {
			i++;
			continue;
		}
		if (c === "/" && src[i + 1] === "/") {
			while (i < src.length && src[i] !== "\n") i++;
			continue;
		}
		if (c === "/" && src[i + 1] === "*") {
			i += 2;
			while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) {
				if (src[i] === "\n") line++;
				i++;
			}
			i += 2;
			continue;
		}
		if (c === '"' || c === "'") {
			const q = c;
			const at = i;
			let s = c;
			i++;
			while (i < src.length && src[i] !== q) {
				if (src[i] === "\\") {
					s += src[i] + (src[i + 1] ?? "");
					if (src[i] === "\n") line++;
					i += 2;
					continue;
				}
				if (src[i] === "\n") line++;
				s += src[i++];
			}
			s += src[i] ?? "";
			i++;
			push(s, at);
			continue;
		}
		if (/[A-Za-z_]/.test(c)) {
			const at = i;
			let s = "";
			while (i < src.length && /[A-Za-z0-9_]/.test(src[i])) s += src[i++];
			push(s, at);
			continue;
		}
		if (/[0-9]/.test(c)) {
			const at = i;
			let s = "";
			while (i < src.length && /[0-9.xXa-fA-F]/.test(src[i])) s += src[i++];
			push(s, at);
			continue;
		}
		if (c === ":" && src[i + 1] === ":") {
			push("::", i);
			i += 2;
			continue;
		}
		push(c, i);
		i++;
	}
	return out;
}

function fileId(path: string, root: string): string {
	return relative(root, path).replaceAll(sep, "_").replace(/\W/g, "_");
}

function parseArgs(toks: Tok[], i: number): { specs: string[]; script: Meta[]; meta: Meta[]; editor: Meta[]; next: number } {
	const specs: string[] = [];
	const script: Meta[] = [];
	const meta: Meta[] = [];
	const editor: Meta[] = [];
	if (toks[i]?.t !== "(") return { specs, script, meta, editor, next: i };
	i++;
	const pullValue = () => {
		const t = toks[i];
		if (!t) return "";
		if (t.t === "(") {
			let d = 0;
			let s = "";
			while (i < toks.length) {
				const x = toks[i++].t;
				if (x === "(") d++;
				if (x === ")") {
					d--;
					if (d === 0) break;
				}
				s += x;
			}
			return s;
		}
		i++;
		return t.t.replace(/^"(.*)"$/, "$1");
	};
	const pullList = (): Meta[] => {
		const items: Meta[] = [];
		if (toks[i]?.t !== "(") return items;
		i++;
		while (i < toks.length && toks[i].t !== ")") {
			if (toks[i].t === ",") {
				i++;
				continue;
			}
			const key = toks[i++].t;
			let value = "true";
			if (toks[i]?.t === "=") {
				i++;
				value = pullValue();
			}
			items.push({ key, value });
		}
		if (toks[i]?.t === ")") i++;
		return items;
	};
	while (i < toks.length && toks[i].t !== ")") {
		if (toks[i].t === ",") {
			i++;
			continue;
		}
		const key = toks[i++].t;
		if (toks[i]?.t === "=") {
			i++;
			if ((key === "script" || key === "meta" || key === "editor") && toks[i]?.t === "(") {
				const items = pullList();
				if (key === "script") script.push(...items);
				else if (key === "editor") editor.push(...items);
				else meta.push(...items);
			} else meta.push({ key, value: pullValue() });
		} else specs.push(key);
	}
	if (toks[i]?.t === ")") i++;
	return { specs, script, meta, editor, next: i };
}

function matchParen(src: string, openAt: number): number {
	let d = 0;
	let i = openAt;
	while (i < src.length) {
		const c = src[i];
		if (c === "/" && src[i + 1] === "/") {
			while (i < src.length && src[i] !== "\n") i++;
			continue;
		}
		if (c === "/" && src[i + 1] === "*") {
			i += 2;
			while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++;
			i += 2;
			continue;
		}
		if (c === '"' || c === "'" || c === "`") {
			const q = c;
			i++;
			while (i < src.length && src[i] !== q) {
				if (src[i] === "\\") i += 2;
				else i++;
			}
			i++;
			continue;
		}
		if (c === "(") d++;
		else if (c === ")") {
			d--;
			if (d === 0) return i;
		}
		i++;
	}
	return src.length;
}

type SpecBag = { meta: Meta[] };

function specValue(value: unknown): string {
	if (value === true) return "true";
	if (value === false) return "false";
	return String(value);
}

function applySpec(spec: object = {}): SpecBag {
	const meta: Meta[] = [];
	for (const [key, value] of Object.entries(spec)) meta.push({ key, value: specValue(value) });
	return { meta };
}

function NB3DFunction(spec?: NB3DFunctionSpec): SpecBag {
	return applySpec(spec);
}

function NB3DProperty(spec?: NB3DPropertySpec): SpecBag {
	return applySpec(spec);
}

function NB3DClass(spec?: NB3DClassSpec): SpecBag {
	return applySpec(spec);
}

function execMacro(text: string, where: string): SpecBag {
	try {
		return new Function("NB3DClass", "NB3DFunction", "NB3DProperty", `"use strict"; return (${text});`)(NB3DClass, NB3DFunction, NB3DProperty) as SpecBag;
	} catch (e) {
		throw new SyntaxError(`${where}: ${e instanceof Error ? e.message : e}`);
	}
}

function splitParams(src: string): Param[] {
	const parts: string[] = [];
	let d = 0;
	let cur = "";
	for (const ch of src) {
		if (ch === "(" || ch === "<") d++;
		else if (ch === ")" || ch === ">") d--;
		if (ch === "," && d === 0) {
			parts.push(cur.trim());
			cur = "";
		} else cur += ch;
	}
	if (cur.trim()) parts.push(cur.trim());
	const out: Param[] = [];
	for (const p of parts) {
		if (!p || p === "void") continue;
		const srcp = p.replace(/(?:\. ){2}\./g, "...");
		let body = srcp;
		let def: string | undefined;
		let depth = 0;
		let eq = -1;
		for (let n = 0; n < p.length; n++) {
			const ch = p[n];
			if (ch === "<" || ch === "(") depth++;
			else if (ch === ">" || ch === ")") depth--;
			else if (ch === "=" && depth === 0) {
				eq = n;
				break;
			}
		}
		if (eq >= 0) {
			def = p.slice(eq + 1).trim();
			body = p.slice(0, eq).trim();
		}
		let optional = false;
		if (def === "nullptr") {
			optional = true;
			def = undefined;
		}
		const m = body.match(/^(.*?)(?:\s+|\s*[*&]\s*)([A-Za-z_]\w*)$/);
		if (!m) {
			out.push({ type: body, name: "" });
			continue;
		}
		let type = m[1].trim().replace(/\s*::\s*/g, "::");
		const name = m[2];
		if (body.includes("&") && !type.endsWith("&")) type = (type + " &").trim();
		if (/\*\s*$/.test(body.slice(0, body.length - name.length)) && !type.endsWith("*")) type = (type + "*").trim();
		const item: Param = { type, name };
		if (def) item.def = def;
		if (optional) item.optional = true;
		out.push(item);
	}
	return out;
}

function normType(s: string): string {
	return s.replace(/\s*([<>*,&])\s*/g, "$1").replace(/\s+/g, " ").trim();
}

function enumSize(t: string): number {
	const s = t.replace(/\s+/g, " ").trim();
	if (s === "uint8_t" || s === "int8_t" || s === "char" || s === "unsigned char" || s === "signed char" || s === "bool") return 1;
	if (s === "uint16_t" || s === "int16_t" || s === "short" || s === "unsigned short") return 2;
	if (s === "uint64_t" || s === "int64_t" || s === "long long" || s === "unsigned long long") return 8;
	return 4;
}

export function parseHeaderText(src: string, path: string, root: string): Header | null {
	if (!src.includes("NB3DClass") && !src.includes("NB3DStruct") && !src.includes("NB3DEnum") && !src.includes("GENERATED_BODY")) return null;
	const inc = src.match(/#include\s+"([^"]+\.generated\.h)"/);
	const toks = lex(src);
	const classes: Klass[] = [];
	const enums: EnumDef[] = [];
	const ns: string[] = [];
	const nsDepth: number[] = [];
	let depthNs = 0;
	let pendingNs = false;
	let i = 0;
	while (i < toks.length) {
		const t = toks[i];
		if (t.t === "{") {
			depthNs++;
			if (pendingNs) {
				nsDepth.push(depthNs);
				pendingNs = false;
			}
			i++;
			continue;
		}
		if (t.t === "}") {
			depthNs--;
			if (nsDepth.length && depthNs + 1 === nsDepth[nsDepth.length - 1]) {
				ns.pop();
				nsDepth.pop();
			}
			i++;
			continue;
		}
		if (t.t === "namespace" && toks[i + 1] && /^[A-Za-z_]/.test(toks[i + 1].t)) {
			if (toks[i + 2]?.t === "=") {
				while (i < toks.length && toks[i].t !== ";") i++;
				if (toks[i]?.t === ";") i++;
				continue;
			}
			ns.push(toks[i + 1].t);
			pendingNs = true;
			i += 2;
			continue;
		}
		if (t.t === "NB3DEnum") {
			const spec = parseArgs(toks, i + 1);
			i = spec.next;
			while (i < toks.length && toks[i].t !== "enum" && toks[i].t !== ";") i++;
			if (toks[i]?.t !== "enum") continue;
			i++;
			if (toks[i]?.t === "class" || toks[i]?.t === "struct") i++;
			const ename = toks[i]?.t ?? "";
			i++;
			let esize = 4;
			if (toks[i]?.t === ":") {
				i++;
				const parts: string[] = [];
				while (i < toks.length && toks[i].t !== "{") parts.push(toks[i++].t);
				esize = enumSize(parts.join(" "));
			}
			while (i < toks.length && toks[i].t !== "{") i++;
			if (toks[i]?.t !== "{") continue;
			i++;
			const values: { name: string; value: number }[] = [];
			let nextv = 0;
			while (i < toks.length && toks[i].t !== "}") {
				if (toks[i].t === ",") {
					i++;
					continue;
				}
				if (!/^[A-Za-z_]/.test(toks[i].t)) {
					i++;
					continue;
				}
				const vn = toks[i++].t;
				let vv = nextv;
				if (toks[i]?.t === "=") {
					i++;
					let sign = 1;
					if (toks[i]?.t === "-") {
						sign = -1;
						i++;
					}
					vv = sign * (parseInt(toks[i]?.t ?? "0", 10) || 0);
					if (toks[i]) i++;
				}
				values.push({ name: vn, value: vv });
				nextv = vv + 1;
			}
			if (toks[i]?.t === "}") i++;
			if (ename && values.length) enums.push({ name: ename, size: esize, values });
			continue;
		}
		if ((t.t === "NB3DClass" || t.t === "NB3DStruct") && (toks[i + 1]?.t === "(" || toks[i + 1]?.t === "class" || toks[i + 1]?.t === "struct")) {
			let spec: SpecBag = { meta: [] };
			i++;
			if (toks[i]?.t === "(") {
				const close = matchParen(src, toks[i].at);
				let j = i;
				while (j < toks.length && toks[j].at <= close) j++;
				if (toks[j]?.t !== "class" && toks[j]?.t !== "struct") {
					i = j;
					continue;
				}
				spec = execMacro(src.slice(t.at, close + 1), `${path}:${t.line}`);
				i = j;
			}
			while (i < toks.length && toks[i].t !== "class" && toks[i].t !== "struct") i++;
			if (i >= toks.length) break;
			const kind = toks[i].t as "class" | "struct";
			i++;
			const names: string[] = [];
			while (i < toks.length && toks[i].t !== ":" && toks[i].t !== "{") {
				if (/^[A-Za-z_]/.test(toks[i].t) && toks[i].t !== "final") names.push(toks[i].t);
				i++;
			}
			const name = names[names.length - 1] ?? "";
			let superName = "";
			if (toks[i]?.t === ":") {
				i++;
				const bases: string[] = [];
				let cur = "";
				while (i < toks.length && toks[i].t !== "{") {
					if (toks[i].t === ",") {
						if (cur.trim()) bases.push(cur.trim());
						cur = "";
					} else if (toks[i].t !== "public" && toks[i].t !== "protected" && toks[i].t !== "private") {
						cur += toks[i].t;
					}
					i++;
				}
				if (cur.trim()) bases.push(cur.trim());
				superName = bases[0] ?? "";
			}
			while (i < toks.length && toks[i].t !== "{") i++;
			if (toks[i]?.t !== "{") break;
			i++;
			let depth = 1;
			let line = 0;
			const fns: Fn[] = [];
			const props: Prop[] = [];
			while (i < toks.length && depth > 0) {
				const x = toks[i];
				if (x.t === "{") {
					depth++;
					i++;
					continue;
				}
				if (x.t === "}") {
					depth--;
					i++;
					continue;
				}
				if (depth === 1 && x.t === "GENERATED_BODY") {
					line = x.line;
					i++;
					if (toks[i]?.t === "(") {
						while (i < toks.length && toks[i].t !== ")") i++;
						if (toks[i]?.t === ")") i++;
					}
					continue;
				}
				if (depth === 1 && toks[i + 1]?.t === "(" && (x.t === "NB3DFunction" || x.t === "NB3DProperty")) {
					const kindTag = x.t;
					const where = `${path}:${x.line}`;
					i++;
					let a: SpecBag = { meta: [] };
					if (toks[i]?.t === "(") {
						const close = matchParen(src, toks[i].at);
						a = execMacro(src.slice(x.at, close + 1), where);
						while (i < toks.length && toks[i].at <= close) i++;
					}
					if (kindTag === "NB3DFunction" && toks[i]?.t === "template") {
						i++;
						if (toks[i]?.t === "<") {
							let d = 0;
							while (i < toks.length) {
								if (toks[i].t === "<") d++;
								else if (toks[i].t === ">") {
									d--;
									if (d === 0) {
										i++;
										break;
									}
								}
								i++;
							}
						}
					}
					if (kindTag === "NB3DFunction" && toks[i]?.t === ";") {
						const name = a.meta.find((m) => m.key === "Name")?.value;
						const ret = a.meta.find((m) => m.key === "Return")?.value ?? "void";
						if (!name || !/^[A-Za-z_]\w*$/.test(name) || !a.meta.some((m) => m.key === "Call" && m.value))
							throw new SyntaxError(`${where}: script-only NB3DFunction requires a Name and Call`);
						fns.push({ name, ret, params: [], isStatic: false, script: [], editor: [],
							meta: [...a.meta, { key: "ScriptOnly", value: "true" }] });
						i++;
						continue;
					}
					if (kindTag === "NB3DProperty" && toks[i]?.t === ";") {
						i++;
						const meta = (key: string) => a.meta.find((m) => m.key === key)?.value;
						props.push({
							name: meta("Name") ?? "",
							type: normType(meta("Type") ?? "float"),
							flags: a.meta.some(({ key, value }) => key === "EditAnywhere" && value === "true") ? ["EditAnywhere"] : [],
							meta: a.meta,
							count: 1,
						});
						continue;
					}
					const head: Tok[] = [];
					while (i < toks.length && toks[i].t !== "(" && toks[i].t !== ";") head.push(toks[i++]);
					if (kindTag === "NB3DFunction" && toks[i]?.t === "(") {
						i++;
						const raw: string[] = [];
						let d = 1;
						while (i < toks.length && d > 0) {
							if (toks[i].t === "(") d++;
							else if (toks[i].t === ")") d--;
							if (d > 0) raw.push(toks[i].t);
							i++;
						}
						while (i < toks.length && toks[i].t !== ";" && toks[i].t !== "{") i++;
						if (toks[i]?.t === "{") {
							let d = 1;
							i++;
							while (i < toks.length && d > 0) {
								if (toks[i].t === "{") d++;
								else if (toks[i].t === "}") d--;
								i++;
							}
						} else if (toks[i]?.t === ";") i++;
						const idents = head.filter((h) => /^[A-Za-z_]/.test(h.t) && !["virtual", "static", "inline", "explicit", "constexpr", "const"].includes(h.t));
						const fname = idents[idents.length - 1]?.t ?? "";
						const ret = head
							.slice(0, head.length - 1)
							.map((h) => h.t)
							.filter((t) => !["virtual", "static", "inline", "explicit", "constexpr"].includes(t))
							.join(" ")
							.replace(/\s+\*/g, "*")
							.replace(/\s+&/g, "&")
							.trim();
						fns.push({
							name: fname,
							ret: ret || "void",
							params: splitParams(raw.join(" ")),
							isStatic: head.some((h) => h.t === "static"),
							script: [],
							meta: a.meta,
							editor: [],
						});
					} else {
						while (i < toks.length && toks[i].t !== ";") head.push(toks[i++]);
						if (toks[i]?.t === ";") i++;
						let end = head.findIndex((h) => h.t === "=");
						if (end < 0) end = head.length;
						const decl = head.slice(0, end);
						const bracket = decl.findIndex((h) => h.t === "[");
						const named = bracket < 0 ? decl : decl.slice(0, bracket);
						let count = 1;
						if (bracket >= 0) {
							const n = parseInt(decl[bracket + 1]?.t ?? "", 10);
							if (n > 0) count = n;
						}
						const idents = named.filter((h) => /^[A-Za-z_]/.test(h.t) && !["const", "static", "mutable", "inline", "constexpr"].includes(h.t));
						const pname = idents[idents.length - 1]?.t ?? "";
						const cut = named.findIndex((h) => h.t === pname);
						const type = normType(named.slice(0, cut).map((h) => h.t).join(" "));
						props.push({
							name: pname,
							type,
							flags: a.meta.some(({ key, value }) => key === "EditAnywhere" && value === "true") ? ["EditAnywhere"] : [],
							meta: a.meta,
							count,
						});
					}
					continue;
				}
				i++;
			}
			if (name && !line) line = t.line;
			if (name && line) {
				classes.push({
					name,
					superName,
					ns: ns.join("::"),
					kind,
					line,
					fns,
					props,
					meta: spec.meta,
					fileId: fileId(path, root),
				});
			}
			continue;
		}
		if (t.t === "}" && ns.length) ns.pop();
		i++;
	}
	if (!classes.length && !enums.length) return null;
	const include = inc?.[1] ?? `${path.split(sep).pop()!.replace(/\.(h|hpp)$/, "")}.generated.h`;
	return { path, include, fileId: fileId(path, root), classes, enums };
}

function parseHeader(path: string, root: string): Header | null {
	return parseHeaderText(readFileSync(path, "utf8"), path, root);
}

export function collectSources(dir: string, exts: Set<string>): string[] {
	const out: string[] = [];
	const walkSrc = (d: string) => {
		for (const ent of readdirSync(d, { withFileTypes: true })) {
			if (ent.name === "build" || ent.name === "build-rmlui" || ent.name.startsWith(".")) continue;
			const p = join(d, ent.name);
			if (ent.isDirectory()) walkSrc(p);
			else if (exts.has(extname(ent.name))) out.push(p);
		}
	};
	walkSrc(dir);
	return out;
}

export function collectDir(root: string, base = root): Header[] {
	if (statSync(root).isFile()) {
		const h = parseHeader(root, dirname(root));
		return h ? [h] : [];
	}
	const files: string[] = [];
	walk(root, files);
	const headers: Header[] = [];
	for (const f of files) {
		const h = parseHeader(f, base);
		if (h) headers.push(h);
	}
	return headers;
}
