import { writeIfChanged } from "./write";
import { isRoot, rootOf, isTypedArray, type ClassDef, type FuncDef, type ModuleDef, type PropDef } from "./gen_bind.ts";
import type { EnumDef } from "./parser.ts";

const jsName = (c: ClassDef) => c.js ?? c.class;

function lookup(classes: ClassDef[], cpp: string): string | undefined {
	const t = cpp.replace(/\s+/g, "");
	for (const c of classes) {
		if (c.free) continue;
		const full = (c.self ?? "").replace(/\*$/, "").replace(/\s+/g, "");
		if (full === t || c.cpp === t) return jsName(rootOf(c, new Map(classes.map((x) => [x.cpp, x]))));
	}
	return undefined;
}

function tsOf(classes: ClassDef[], raw: string, keys?: [string, string], enums: EnumDef[] = []): string {
	const opt = raw.endsWith("?");
	const t = opt ? raw.slice(0, -1) : raw;
	let s: string;
	if (isTypedArray(t) || enums.some(e => e.name === t)) s = t;
	else if (t === "void") s = "void";
	else if (t === "bool") s = "boolean";
	else if (t === "int" || t === "float" || t === "double" || t === "uint64_t" || t === "unsigned") s = "number";
	else if (t === "std::string" || t === "std::string_view" || t === "const std::string&") s = "string";
	else if (t === "std::span<const uint8_t>") s = "Uint8Array";
	else if (t === "...") s = "string";
	else if (t === "void*") s = "(event: RmlEvent, element: Element, document: Element) => void";
	else if (t === "StyleProxy") s = "{ [name: string]: string }";
	else if (t === "Rml::ElementList" || t === "Rml::ElementPtr") s = "Element";
	else if (t === "std::pair<int, int>") s = `{ ${keys?.[0] ?? "a"}: number; ${keys?.[1] ?? "b"}: number }`;
	else if (t.startsWith("SharedPtr<") && t.endsWith(">")) {
		s = (lookup(classes, t.slice("SharedPtr<".length, -1)) ?? "object") + " | undefined";
	} else if (t.startsWith("std::vector<") && t.endsWith(">")) {
		const inner = t.slice("std::vector<".length, -1).trim();
		const element = tsOf(classes, inner);
		s = element.includes(" | ") ? `(${element})[]` : `${element}[]`;
	} else if (t.endsWith("*")) {
		s = lookup(classes, t.slice(0, -1)) ?? "object";
		s += " | undefined";
	} else if (t.startsWith("const ") && t.endsWith("&")) {
		s = lookup(classes, t.slice("const ".length, -1).trim()) ?? "unknown";
	} else s = lookup(classes, t) ?? "unknown";
	if (t === "Rml::ElementList") s += "[]";
	if (opt && s !== "void" && !s.includes("undefined")) s += " | undefined";
	return s;
}

function params(classes: ClassDef[], ps?: FuncDef["params"], enums: EnumDef[] = []): string {
	if (!ps) return "";
	return ps
		.map((p) => {
			if (p.type === "..." || p.type.startsWith("...")) return `...${p.name}: unknown[]`;
			const opt = p.def != null || p.type.endsWith("?");
			const ty = tsOf(classes, p.type.endsWith("?") ? p.type.slice(0, -1) : p.type, undefined, enums);
			return `${p.name}${opt ? "?" : ""}: ${ty}`;
		})
		.join(", ");
}

function typeSig(classes: ClassDef[], f: FuncDef, stat: boolean, enums: EnumDef[]): string {
	const base = lookup(classes, f.typeBase!) ?? "object";
	const rest = (f.params ?? []).filter((p) => p.type !== "NB3DType");
	const tail = rest.length ? ", " + params(classes, rest, enums) : "";
	return `\t${stat ? "static " : ""}${f.name}<T extends ${base}>(type: new () => T${tail}): T | undefined;`;
}

function writable(p: PropDef) {
	return !!(p.field || p.set || p.setCall);
}

function body(classes: ClassDef[], group: ClassDef[], enums: EnumDef[]): string {
	const lines: string[] = [];
	const seenF = new Set<string>();
	const seenP = new Set<string>();
	for (const c of group) {
		for (const p of c.props ?? []) {
			const name = p.name;
			if (seenP.has(name)) continue;
			seenP.add(name);
			const ro = writable(p) ? "" : "readonly ";
			lines.push(`\t${ro}${name}: ${tsOf(classes, p.type, p.keys, enums)};`);
		}
		for (const f of c.funcs ?? []) {
			if (f.isStatic || seenF.has(f.name)) continue;
			seenF.add(f.name);
			lines.push(f.typeBase ? typeSig(classes, f, false, enums) : `\t${f.name}(${params(classes, f.params, enums)}): ${tsOf(classes, f.ret, f.keys, enums)};`);
		}
	}
	return lines.join("\n");
}

export function emitDts(classes: ClassDef[], modules: ModuleDef[], enums: EnumDef[], out: string) {
	const byCpp = new Map(classes.map((c) => [c.cpp, c]));
	const roots = classes.filter((c) => isRoot(c, byCpp));
	const seen = new Set<string>();
	const ordered: ClassDef[] = [];
	const visit = (c: ClassDef) => {
		if (seen.has(c.cpp)) return;
		seen.add(c.cpp);
		if (c.super) {
			const s = byCpp.get(c.super);
			if (s) {
				const r = rootOf(s, byCpp);
				if (r !== c) visit(r);
			}
		}
		ordered.push(c);
	};
	for (const c of roots) visit(c);
	const chunks: string[] = classes.some(type => type.funcs?.some(fn => fn.params?.some(param => param.type === "void*"))) ? [
		`interface RmlEvent {\n\ttype: string;\n\tcurrent_element: Element;\n\ttarget_element: Element;\n\tparameters: { [name: string]: string | number | boolean };\n}`,
	] : [];
	const exports: string[] = [];
	for (const c of ordered) {
		const group = classes.filter((x) => !x.free && rootOf(x, byCpp) === c);
		const sup = c.super ? byCpp.get(c.super) : undefined;
		const ext = sup && !sup.free ? ` extends ${jsName(rootOf(sup, byCpp))}` : "";
		const inner = body(classes, group, enums);
		const name = jsName(c);
		const statics = group
			.flatMap((x) => x.funcs ?? [])
			.filter((f) => f.isStatic)
			.map((f) => (f.typeBase ? typeSig(classes, f, true, enums) : `\tstatic ${f.name}(${params(classes, f.params, enums)}): ${tsOf(classes, f.ret, f.keys, enums)};`))
			.join("\n");
		if (c.singleton) {
			exports.push(`		readonly ${c.singleton}: typeof ${c.singleton};`);
			chunks.push(`interface ${name}${ext} {${inner ? "\n" + inner + "\n" : ""}}`);
			chunks.push(`declare const ${c.singleton}: ${name};`);
		} else if (c.kind === "value" || c.ctor !== undefined) {
			exports.push(`		readonly ${name}: typeof ${name};`);
			const n = c.kind === "value" ? (c.props ?? []).filter((p) => p.type === "float" || p.type === "double").length : 0;
			const args = c.kind === "value" ? Array.from({ length: n }, (_, i) => `a${i}?: number`).join(", ") : "";
			const access = ordered.some(derived => derived.super === c.cpp) ? "protected" : "private";
			const constructor = c.ctor === false ? `\t${access} constructor();` : `\tconstructor(${args});`;
			const members = [statics, inner, constructor].filter(Boolean).join("\n");
			chunks.push(`declare class ${name}${ext} {\n${members}\n}`);
		} else chunks.push(`interface ${name}${ext} {${inner ? "\n" + inner + "\n" : ""}}`);
		for (const x of group) {
			const self = (x.self ?? "").replace(/\*$/, "");
			if (!self.startsWith("Rml::")) continue;
			const alias = `Rml${jsName(x)}`;
			if (alias === name) continue;
			chunks.push(`type ${alias} = ${name};`);
		}
	}
	for (const enumeration of enums) {
		chunks.push(`declare enum ${enumeration.name} {\n${enumeration.values.map(value => `\t${value.name} = ${value.value},`).join("\n")}\n}`);
		exports.push(`\t\treadonly ${enumeration.name}: typeof ${enumeration.name};`);
	}
	const globals = classes.find((c) => c.free && c.cpp === "global");
	if (globals) {
		for (const f of globals.funcs ?? []) chunks.push(`declare function ${f.name}(${params(classes, f.params, enums)}): ${tsOf(classes, f.ret, f.keys, enums)};`);
	}
	for (const c of classes) {
		if (!c.free || c.cpp === "global") continue;
		exports.push(`		readonly ${c.class}: typeof ${c.class};`);
		const fields = (c.funcs ?? [])
			.map((f) => (f.typeBase ? typeSig(classes, f, false, enums).replace(/^\t/, "\tfunction ") : `\tfunction ${f.name}(${params(classes, f.params, enums)}): ${tsOf(classes, f.ret, f.keys, enums)};`))
			.join("\n");
		chunks.push(`declare namespace ${c.class} {\n${fields}\n}`);
	}
	const byMod = new Map<string, ModuleDef["exports"]>();
	for (const m of modules) {
		const list = byMod.get(m.module) ?? [];
		list.push(...m.exports);
		byMod.set(m.module, list);
	}
	for (const [mod, exps] of byMod) {
		if (!classes.some((c) => c.free && c.class === mod)) exports.push(`		readonly ${mod}: typeof ${mod};`);
		const fields = exps
			.map((e) => {
				if (e.kind === "Contexts") return `\tconst ${e.name}: { [name: string]: Context | undefined };`;
				return `\tconst ${e.name}: unknown;`;
			})
			.join("\n");
		chunks.push(`declare namespace ${mod} {\n${fields}\n}`);
	}
	chunks.push(`declare module "*.node" {
	const engine: {
${exports.join("\n")}
		start(title: string, width: number, height: number, frameLimit?: number, borderless?: boolean): unknown;
		observeScene(root?: Node, listener?: (node: number, kind: "insert" | "remove" | "move" | "visibility" | "components" | "name" | "transform" | "layer" | "property", index: number, field: string, destination: number) => void, target?: number): void;
		bindGame(game: Game, callbacks: {
			start(): void;
			stop(): void;
			fixedUpdate(dt: number): void;
			update(dt: number): void;
			contact(method: "onCollisionEnter" | "onCollisionExit" | "onTriggerEnter" | "onTriggerExit", a: Node, b: Node): void;
			stateChanged(): void;
			frameEnded(): void;
			error(error: unknown): void;
		}): void;
		step(prepareScene?: (width: number, height: number) => void, handleEscape?: () => boolean, canClose?: () => boolean, inputBlocked?: boolean): boolean;
		stop(): void;
	};
	export default engine;
}`);
	writeIfChanged(out, `${chunks.join("\n\n")}\n`);
}
