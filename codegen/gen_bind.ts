import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ejs from "ejs";
import type { Fn, Header, Klass } from "./parser.ts";
import { emitDts } from "./gen_dts.ts";

const views = join(dirname(fileURLToPath(import.meta.url)), "data");
const ejsOpts = { root: views, views: [views], filename: "", escape: (s: string) => s };
const render = (name: string, data: object) =>
	ejs.render(readFileSync(join(views, name), "utf8"), data, { ...ejsOpts, filename: join(views, name) });

type Type = { cpp: string; optional: boolean; a?: string; b?: string; varargs?: boolean; deref?: boolean; typeArg?: boolean };
type Param = { type: Type; name: string; def?: string };
export type FuncDef = {
	name: string;
	cpp?: string;
	ret: string;
	params?: Array<{ type: string; name: string; def?: string }>;
	call?: string;
	pre?: string | string[];
	keys?: [string, string];
	isStatic?: boolean;
	typeBase?: string;
	typeNew?: boolean;
};
export type PropDef = {
	name: string;
	type: string;
	get?: string;
	set?: string;
	getCall?: string;
	setCall?: string;
	getPre?: string | string[];
	setPre?: string | string[];
	nullableSelf?: boolean;
	keys?: [string, string];
	field?: boolean;
	enumName?: string;
	def?: string;
};
export type ClassDef = {
	class: string;
	cpp: string;
	js?: string;
	self?: string;
	super?: string;
	free?: boolean;
	ctor?: boolean;
	singleton?: string;
	kind?: "ref" | "value" | "rml" | "heap" | "keep";
	stem: string;
	funcs?: FuncDef[];
	props?: PropDef[];
};
export type ModuleDef = { module: string; exports: Array<{ name: string; kind: string }> };
type Item = {
	unit: string;
	scope: string;
	table: string;
	kind: "fn" | "get" | "set";
	ret: Type;
	name: string;
	params: Param[];
	member?: string;
	call?: string;
	pre?: string[];
	nullableSelf?: boolean;
	free: boolean;
	selfType: string;
	field?: boolean;
	enumName?: string;
	stem: string;
	owner: string;
	stat?: boolean;
	typeBase?: string;
	typeNew?: boolean;
	typeCases?: { index: number; cpp: string; call: string }[];
	typeIndex?: number;
};

const preOf = (p?: string | string[]) => (p == null ? undefined : Array.isArray(p) ? p : [p]);
const idOf = (c: ClassDef) => (c.js ?? c.class).toLowerCase();
const pascal = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const camel = (s: string) => (s && s[0]! >= "A" && s[0]! <= "Z" ? s[0]!.toLowerCase() + s.slice(1) : s);
const stripPtr = (t: string) => (t.endsWith("*") ? t.slice(0, -1) : t);
const write = (path: string, s: string) => writeFileSync(path, s.endsWith("\n") ? s : s + "\n");

function parseType(tok: string, keys?: [string, string]): Type {
	let optional = false;
	if (tok.endsWith("?")) {
		optional = true;
		tok = tok.slice(0, -1);
	}
	if (tok === "...") return { cpp: "...", optional: false, varargs: true };
	if (tok === "VibeType") return { cpp: "VibeType", optional, typeArg: true };
	if (tok === "std::string" || tok === "std::string_view" || tok === "const std::string&") return { cpp: "std::string", optional };
	const value = tok.match(/^(?:const\s+)?(Vector2|Vector3|Vector4|Color|Matrix|AABB)\s*&$/);
	if (value) tok = value[1];
	const objRef = tok.match(/^const\s+([A-Za-z_]\w*)\s*&$/);
	if (objRef) return { cpp: `${objRef[1]}*`, optional, deref: true };
	const t: Type = { cpp: tok, optional };
	if (tok === "std::pair<int, int>") {
		if (!keys) throw new Error("pair needs keys");
		t.a = keys[0];
		t.b = keys[1];
	}
	return t;
}

export function rootOf(cls: ClassDef, byCpp: Map<string, ClassDef>): ClassDef {
	let cur = cls;
	while (cur.super) {
		const n = byCpp.get(cur.super);
		if (!n || n.stem !== cur.stem) break;
		cur = n;
	}
	return cur;
}

export function isRoot(cls: ClassDef, byCpp: Map<string, ClassDef>) {
	return !cls.free && !!cls.self && rootOf(cls, byCpp) === cls;
}

function flatten(classes: ClassDef[]): Item[] {
	const byCpp = new Map(classes.map((c) => [c.cpp, c]));
	const items: Item[] = [];
	for (const cls of classes) {
		const scope = idOf(cls);
		const table = idOf(rootOf(cls, byCpp));
		const selfType = cls.self ?? "";
		const free = !!cls.free;
		const base = { unit: cls.stem.toLowerCase(), scope, table, selfType, free, stem: cls.stem, owner: cls.cpp };
		for (const f of cls.funcs ?? []) {
			items.push({
				...base,
				kind: "fn",
				ret: parseType(f.ret, f.keys),
				name: f.name,
				member: f.cpp ?? f.name,
				params: (f.params ?? []).map((p) => ({ type: parseType(p.type), name: p.name, def: p.def })),
				call: f.call,
				pre: preOf(f.pre),
				stat: f.isStatic,
				typeBase: f.typeBase,
				typeNew: f.typeNew,
			});
		}
		for (const p of cls.props ?? []) {
			const ty = parseType(p.type, p.keys);
			if (p.field || p.get || p.getCall || (!p.set && !p.setCall)) {
				items.push({
					...base,
					kind: "get",
					ret: ty,
					name: metaOf(p.meta, "Name") ?? p.name,
					params: [],
					member: p.get,
					call: p.getCall,
					pre: preOf(p.getPre),
					nullableSelf: p.nullableSelf,
					field: p.field,
					enumName: p.enumName,
				});
			}
			if (p.field || p.set || p.setCall) {
				items.push({
					...base,
					kind: "set",
					ret: { cpp: "void", optional: false },
					name: metaOf(p.meta, "Name") ?? p.name,
					params: [{ type: { cpp: ty.cpp, optional: ty.optional && ty.cpp.endsWith("*") }, name: "value" }],
					member: p.set,
					call: p.setCall,
					pre: preOf(p.setPre),
					nullableSelf: p.nullableSelf,
					field: p.field,
					enumName: p.enumName,
				});
			}
		}
	}
	return items;
}

const sym = (it: Item) => `${it.unit}_${it.scope}_${it.kind}_${it.name}`;

function retCpp(t: Type) {
	return t.cpp === "std::pair<int, int>" && t.optional ? "std::optional<std::pair<int, int>>" : t.cpp;
}

function paramCpp(t: Type) {
	if (t.cpp === "std::string") return "const std::string&";
	if (t.cpp === "...") return "const std::vector<std::string>&";
	if (t.cpp.startsWith("std::vector<")) return `const ${t.cpp}&`;
	return t.cpp;
}

function decl(it: Item) {
	const args = [...(it.selfType ? [`${it.selfType} self`] : []), ...it.params.map((p) => `${paramCpp(p.type)} ${p.name}`)];
	return `${retCpp(it.ret)} ${it.member ?? it.name}(${args.join(", ")});`;
}

function buildCall(it: Item) {
	if (it.field) {
		if (it.kind === "get") return it.enumName ? `static_cast<int>(self->${it.name})` : `self->${it.name}`;
		return it.enumName ? `self->${it.name} = static_cast<${it.enumName}>(a0)` : `self->${it.name} = a0`;
	}
	if (it.call) return it.call;
	const args = it.params.map((p, i) => (p.type.cpp === "Rml::ElementPtr" ? `std::move(a${i})` : p.type.deref ? `*a${i}` : `a${i}`)).join(", ");
	const fn = it.member ?? it.name;
	if (it.free) return `${it.owner}::${fn}(${args})`;
	if (it.stat) return `${it.selfType.replace(/\s*\*\s*$/, "")}::${fn}(${args})`;
	const method = it.member ?? (it.kind === "fn" ? it.name : undefined);
	if (!method) throw new Error(`need member or call: ${it.scope}.${it.name}`);
	return it.kind === "get" ? `self->${method}()` : `self->${method}(${args})`;
}

function fillTypes(items: Item[]) {
	for (const it of items) {
		if (!it.typeBase) continue;
		const idx = it.params.findIndex((p) => p.type.typeArg);
		if (idx < 0) throw new Error(`${it.scope}.${it.name} Type needs a VibeType parameter`);
		it.typeIndex = idx;
		it.typeCases = [];
	}
}

function view(it: Item) {
	return {
		sym: sym(it),
		property: it.kind === "set" && !it.stat ? it.name : undefined,
		selfType: it.stat ? "" : it.selfType,
		nullableSelf: !!it.nullableSelf,
		params: it.params.map((p, i) => ({
			i,
			kind: p.type.typeArg ? "type" : p.type.varargs || p.type.cpp === "..." ? "..." : p.type.cpp,
			optional: p.type.optional,
			def: p.def ?? null,
			ctype: p.type.varargs || p.type.cpp === "..." ? "std::vector<std::string>" : p.type.cpp,
			defArg: p.def == null ? null : p.type.cpp === "std::string" ? `std::string(${p.def})` : p.def,
		})),
		ret: it.ret,
		call: it.call ? it.call : buildCall(it),
		pre: it.pre ?? [],
		typeCases: it.typeCases ?? null,
		typeIndex: it.typeIndex ?? 0,
		typeNew: !!it.typeNew,
		typeBase: it.typeBase ?? "",
		loadIndex: Math.max(0, it.params.findIndex((p) => !p.type.typeArg)),
		owner: it.owner,
		member: it.member ?? it.name,
	};
}

function tableViews(items: Item[]) {
	const tables = [...new Set(items.map((it) => it.table))];
	return tables.map((table) => {
		const name = pascal(table);
		const fns = items.filter((it) => it.kind === "fn" && it.table === table);
		const props: { name: string; get: string; set: string }[] = [];
		for (const it of items) {
			if (it.kind === "fn" || it.table !== table) continue;
			let p = props.find((x) => x.name === it.name);
			if (!p) {
				p = { name: it.name, get: "nullptr", set: "nullptr" };
				props.push(p);
			}
			if (it.kind === "get") p.get = sym(it);
			else p.set = sym(it);
		}
		return {
			fnArr: `k${name}Fns`,
			fnAcc: `${name}Fns`,
			fns: fns.map((it) => ({ name: it.name, sym: sym(it), static: !!it.stat })),
			propArr: props.length ? `k${name}Props` : null,
			propAcc: props.length ? `${name}Props` : null,
			props,
		};
	});
}

function emit(header: string, includes: string[], items: Item[]) {
	const stem = header.replace(/\.binding\.h$/, "");
	const declared = includes.some((h) => h.includes(`${stem}.h`));
	const owners = [...new Set(items.filter((it) => it.free).map((it) => it.owner))];
	const namespaces = declared
		? []
		: owners
				.map((owner) => ({
					scope: owner,
					decls: items.filter((it) => it.free && it.owner === owner && !it.typeBase).map(decl),
				}))
				.filter((ns) => ns.decls.length);
	return {
		h: render("h.ejs", { namespaces, syms: items.map(sym), includes }),
		cpp: render("cpp.ejs", { inc: header, includes, fns: items.map(view) }),
	};
}

function bindClasses(classes: ClassDef[], items: Item[]) {
	const byCpp = new Map(classes.map((c) => [c.cpp, c]));
	const out: { name: string; typeCpp: string; fnAcc: string; propAcc: string | null; alloc: boolean; superCpp: string | null; kind: string; ctorFloats: { def: string }[] }[] = [];
	for (const cls of classes) {
		if (!isRoot(cls, byCpp)) continue;
		const table = idOf(cls);
		const name = pascal(table);
		const sup = cls.super ? byCpp.get(cls.super) : undefined;
		const root = sup && !sup.free ? rootOf(sup, byCpp) : undefined;
		const kind = cls.kind === "ref" ? "Ref" : cls.kind === "value" ? "Value" : cls.kind === "rml" ? "Rml" : cls.kind === "keep" ? "Keep" : "Heap";
		out.push({
			name: cls.js ?? cls.class,
			typeCpp: stripPtr(cls.self),
			fnAcc: `${name}Fns`,
			propAcc: items.some((it) => it.table === table && it.kind !== "fn") ? `${name}Props` : null,
			alloc: cls.ctor !== false,
			superCpp: root?.self ? stripPtr(root.self) : null,
			kind,
			ctorFloats: kind === "Value" ? (cls.props ?? []).filter((p) => p.type === "float" || p.type === "double").map((p) => ({ def: p.def ?? "0" })) : [],
		});
	}
	return out;
}

function metaOf(list: { key: string; value: string }[] | undefined, key: string) {
	return list?.find((m) => m.key === key)?.value;
}

function cppType(s: string) {
	let t = s.replace(/\s*::\s*/g, "::").replace(/\s*([<>*,&])\s*/g, "$1").replace(/\s+/g, " ").trim();
	if (t === "std::pair<int,int>") t = "std::pair<int, int>";
	const value = t.match(/^(?:const\s+)?(Vector2|Vector3|Vector4|Color|Matrix|AABB)&$/);
	if (value) t = value[1];
	const ref = t.match(/^const (.+)&$/);
	if (ref && (ref[1].startsWith("std::vector<") || isTypedArray(ref[1]))) t = ref[1];
	return t;
}

function preLines(s: string) {
	const out: string[] = [];
	let cur = "";
	let d = 0;
	for (const ch of s) {
		if (ch === "{") d++;
		else if (ch === "}") d--;
		cur += ch;
		if (d === 0 && (ch === ";" || ch === "}")) {
			const t = cur.trim();
			if (t) out.push(t);
			cur = "";
		}
	}
	const t = cur.trim();
	if (t) out.push(t.endsWith(";") || t.endsWith("}") ? t : t + ";");
	return out;
}

function hiddenByPre(pre?: string) {
	const names = new Set<string>();
	if (!pre) return names;
	for (const stmt of pre.split(";")) {
		const m = stmt.match(/([A-Za-z_]\w*)\s*=/);
		if (m) names.add(m[1]!);
	}
	return names;
}

function bindParams(f: Fn) {
	const typeBase = metaOf(f.meta, "Type");
	const hidden = typeBase ? hiddenByPre(metaOf(f.meta, "Pre")) : new Set<string>();
	const ps = f.params
		.filter((p) => !hidden.has(p.name) && !p.type.replace(/\s+/g, "").includes("std::type_info"))
		.map((p) => ({
			type: cppType(p.type) + (p.optional ? "?" : ""),
			name: p.name,
			def: p.def,
		}));
	if (typeBase) ps.unshift({ type: "VibeType", name: "type", def: undefined });
	return ps.length ? ps : undefined;
}

export function isTypedArray(type: string) {
	return type === "Float32Array" || type === "Int32Array" || type === "Uint8Array" || type === "Uint32Array";
}

function okType(t: string) {
	const base = t.endsWith("?") ? t.slice(0, -1) : t;
	return (
		isTypedArray(base) ||
		base === "bool" ||
		base === "int" ||
		base === "float" ||
		base === "double" ||
		base === "uint64_t" ||
		base === "unsigned" ||
		base === "std::string" ||
		base === "std::pair<int, int>" ||
		base === "Rml::ElementPtr" ||
		base === "void*" ||
		base === "..." ||
		base.endsWith("*") ||
		base.startsWith("std::vector<") ||
		base === "Vector2" ||
		base === "Vector3" ||
		base === "Vector4" ||
		base === "Color" ||
		base === "Matrix" ||
		base === "AABB"
	);
}

function stemOf(path: string) {
	return path.split(/[/\\]/).pop()!.replace(/\.(h|hpp)$/, "");
}

function includesFor(h: Header) {
	const file = h.path.split(/[/\\]/).pop()!;
	if (h.path.includes(`${sep}api${sep}`)) return [];
	return [`"${file}"`];
}

function pushClass(c: Klass, modules: ModuleDef[], enums: Set<string>, stem: string): ClassDef {
	const mod = metaOf(c.meta, "ExportModule");
	const exp = metaOf(c.meta, "ExportName");
	const kind = metaOf(c.meta, "ExportKind");
	if (mod && exp && kind) modules.push({ module: mod, exports: [{ name: exp, kind }] });
	const js = metaOf(c.meta, "Js");
	const jsStatic = (f: Fn) => f.isStatic || (!!metaOf(f.meta, "Type") && !(metaOf(f.meta, "Call") ?? "").includes("self"));
	const free = c.props.length === 0 && c.fns.length > 0 && c.fns.every(jsStatic);
	const singletonRaw = metaOf(c.meta, "Singleton");
	const singleton = singletonRaw === "true" ? camel(c.name) : singletonRaw || undefined;
	return {
		class: free ? c.name : js || c.name,
		cpp: c.name,
		js,
		self: free ? undefined : `${c.ns ? c.ns + "::" : ""}${c.name}*`,
		super: c.superName || undefined,
		free: free || undefined,
		ctor: singleton || free ? undefined : metaOf(c.meta, "Constructible") !== "false",
		singleton,
		stem,
		funcs: c.fns.map((f) => ({
			name: camel(f.name),
			cpp: f.name,
			ret: cppType(f.ret),
			params: bindParams(f),
			isStatic: jsStatic(f),
			call: metaOf(f.meta, "Call"),
			pre: metaOf(f.meta, "Pre") ? preLines(metaOf(f.meta, "Pre")!) : undefined,
			keys: metaOf(f.meta, "Keys")?.split(",").map((s) => s.trim()) as [string, string] | undefined,
			typeBase: metaOf(f.meta, "Type"),
			typeNew: metaOf(f.meta, "New") === "true",
		})),
		props: c.props.flatMap((p) => {
			const raw = cppType(p.type);
			const enumName = enums.has(raw) ? raw : undefined;
			const get = metaOf(p.meta, "Get");
			const set = metaOf(p.meta, "Set");
			const getCall = metaOf(p.meta, "GetCall");
			const setCall = metaOf(p.meta, "SetCall");
			const field = !get && !set && !getCall && !setCall;
			if (field && (p.count > 1 || (!enumName && !okType(raw)))) return [];
			return [
				{
					name: metaOf(p.meta, "Name") ?? p.name,
					type: raw + (!enumName && metaOf(p.meta, "Optional") === "true" ? "?" : ""),
					get,
					set,
					getCall,
					setCall,
					getPre: metaOf(p.meta, "GetPre") ? preLines(metaOf(p.meta, "GetPre")!) : undefined,
					setPre: metaOf(p.meta, "SetPre") ? preLines(metaOf(p.meta, "SetPre")!) : undefined,
					nullableSelf: metaOf(p.meta, "Nullable") === "true" ? true : undefined,
					keys: metaOf(p.meta, "Keys")?.split(",").map((s) => s.trim()) as [string, string] | undefined,
					field: field ? true : undefined,
					enumName,
					def: metaOf(p.meta, "Default"),
				},
			];
		}),
	};
}

function tablesOf(classes: ClassDef[], items: Item[]) {
	const byCpp = new Map(classes.map((c) => [c.cpp, c]));
	const tables = tableViews(items);
	const have = new Set(tables.map((t) => t.fnAcc));
	for (const cls of classes) {
		if (!isRoot(cls, byCpp)) continue;
		const acc = `${pascal(idOf(cls))}Fns`;
		if (have.has(acc)) continue;
		tables.push({ fnArr: "", fnAcc: acc, fns: [], propArr: null, propAcc: null, props: [] });
	}
	return tables;
}

export function emitJsBind(outDir: string, headers: Header[], typesOnly = false) {
	mkdirSync(outDir, { recursive: true });
	const enumDefs = headers.flatMap((h) => h.enums);
	const enums = new Set(enumDefs.map((e) => e.name));
	const modules: ModuleDef[] = [];
	const classes = headers.flatMap((h) => h.classes.map((c) => pushClass(c, modules, enums, stemOf(h.path))));
	const known = new Set(classes.map((c) => c.cpp));
	const byKind = new Map(classes.map((c) => [c.cpp, c]));
	const valueNames = new Set(headers.flatMap((h) => h.classes.filter((k) => k.meta.some((m) => m.key === "Value" && m.value === "true")).map((k) => k.name)));
	const refSuper = (name: string | undefined, seen: Set<string>): boolean => {
		if (!name || seen.has(name)) return false;
		if (name === "RefCounted" || name === "Resource") return true;
		seen.add(name);
		return refSuper(byKind.get(name)?.super, seen);
	};
	for (const c of classes) {
		if ((c.self ?? "").startsWith("Rml::")) c.kind = "rml";
		else if (refSuper(c.super, new Set())) c.kind = "ref";
		else if (valueNames.has(c.cpp)) c.kind = "value";
		else c.kind = "heap";
		if (c.singleton) c.kind = "keep";
	}
	const items = flatten(classes);
	const bound = bindClasses(classes, items);
	fillTypes(items);
	for (const c of classes) if (c.super && !known.has(c.super)) c.super = undefined;
	if (typesOnly) {
		emitDts(classes, modules, enumDefs, join(outDir, "bind.d.ts"));
		return;
	}
	const singletons = bound.flatMap((b, i) => {
		const c = classes.find((x) => stripPtr(x.self ?? "") === b.typeCpp && x.singleton);
		return c?.singleton ? [{ name: c.singleton, cls: i, type: b.typeCpp }] : [];
	});
	const byStem = new Map<string, { includes: string[]; items: Item[] }>();
	for (const h of headers) {
		if (!h.classes.length) continue;
		const stem = stemOf(h.path);
		if (byStem.has(stem)) throw new Error("binding stem clash " + stem);
		byStem.set(stem, { includes: includesFor(h), items: [] });
	}
	for (const it of items) byStem.get(it.stem)!.items.push(it);
	const headersOut: string[] = [];
	const units: string[] = [];
	for (const [stem, u] of byStem) {
		const out = emit(`${stem}.binding.h`, u.includes, u.items);
		write(join(outDir, `${stem}.binding.h`), out.h);
		write(join(outDir, `${stem}.binding.cpp.h`), out.cpp);
		headersOut.push(`${stem}.binding.h`);
		units.push(`${stem}.binding.cpp.h`);
	}
	write(join(outDir, "binding.cpp"), units.map((n) => `#include "${n}"\n`).join(""));
	write(
		join(outDir, "classes.binding.h"),
		render("classes.ejs", {
			headers: headersOut,
			tables: tablesOf(classes, items),
			classes: bound,
			singletons,
			namespaces: classes.filter((c) => c.free && c.cpp !== "global").map((c) => ({ name: c.class, fnAcc: `${pascal(idOf(c))}Fns` })),
			enums: enumDefs,
			exports: modules.flatMap((m) => m.exports.map((x) => ({ module: m.module, name: x.name, kind: x.kind }))),
		}),
	);
	emitDts(classes, modules, enumDefs, join(outDir, "bind.d.ts"));
}
