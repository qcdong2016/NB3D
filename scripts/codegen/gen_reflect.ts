import { writeIfChanged } from "./write";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ejs from "ejs";
import type { Fn, Header, Klass, Meta } from "./parser.ts";

const views = join(dirname(fileURLToPath(import.meta.url)), "data");
const ejsOpts = { root: views, views: [views], filename: "", escape: (s: string) => s };
const render = (name: string, data: object) =>
	ejs.render(readFileSync(join(views, name), "utf8"), data, { ...ejsOpts, filename: join(views, name) });

function cppString(s: string): string {
	const t = String(s ?? "");
	return `"${t.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function qual(c: Klass): string {
	return c.ns ? `${c.ns}::${c.name}` : c.name;
}

function typeClassId(headers: Header[], type: string): string | null {
	let name = type;
	const vector = name.match(/^std::vector<(.+)>$/);
	if (vector) name = vector[1].trim();
	const sp = name.match(/^SharedPtr<(.+)>$/);
	if (sp) name = sp[1];
	name = name.replace(/\*+$/, "");
	for (const h of headers) {
		for (const c of h.classes) {
			if (c.name === name) return `${h.fileId}_${c.name}_Class`;
		}
	}
	return null;
}

function argExpr(type: string, i: number): string {
	let t = type.trim();
	if (t.endsWith("&")) t = t.slice(0, -1).trim();
	return `*static_cast<${t}*>(args[${i}])`;
}

function inherits(headers: Header[], name: string, base: string, seen = new Set<string>()): boolean {
	if (!name || seen.has(name)) return false;
	if (name === base) return true;
	seen.add(name);
	for (const h of headers) {
		for (const c of h.classes) {
			if (c.name === name) return inherits(headers, c.superName, base, seen);
		}
	}
	return false;
}

function invokeCall(q: string, f: Fn): string {
	const callArgs = f.params.map((p, i) => argExpr(p.type, i)).join(", ");
	const recv = f.isStatic ? `${q}::${f.name}` : `static_cast<${q}*>(self)->${f.name}`;
	return `${recv}(${callArgs})`;
}

function classView(headers: Header[], c: Klass) {
	const id = `${c.fileId}_${c.name}`;
	const q = qual(c);
	const fnList = c.fns.filter((f) => !f.meta.some((m) => m.key === "Type" ||
		(m.key === "ScriptOnly" && m.value === "true")));
	const params = fnList.flatMap((f) => f.params.map((p) => ({ name: cppString(p.name), type: cppString(p.type) })));
	const propList = c.props.filter(p => !p.meta.some(m => m.key === "ScriptOnly" && m.value === "true"));
	const meta: Meta[] = [...c.meta];
	for (const f of fnList) meta.push(...f.script, ...f.meta, ...f.editor);
	for (const p of propList) meta.push(...p.meta);
	let poff = 0;
	let moff = c.meta.length;
	const fns = fnList.map((f) => {
		const disp = f.meta.find((m) => m.key === "DisplayName")?.value ?? f.name;
		const ps = f.params.length ? `${id}_Params + ${poff}` : "nullptr";
		const ss = f.script.length ? `${id}_Meta + ${moff}` : "nullptr";
		moff += f.script.length;
		const ms = f.meta.length ? `${id}_Meta + ${moff}` : "nullptr";
		moff += f.meta.length;
		const es = f.editor.length ? `${id}_Meta + ${moff}` : "nullptr";
		moff += f.editor.length;
		poff += f.params.length;
		const ret = f.ret || "void";
		return {
			id,
			name: cppString(f.name),
			disp: cppString(disp),
			ret: cppString(ret),
			ps,
			nparams: f.params.length,
			ss,
			nscript: f.script.length,
			ms,
			nmeta: f.meta.length,
			es,
			neditor: f.editor.length,
			fn: f.name,
			rawRet: ret.endsWith("&") ? ret.slice(0, -1).trim() : ret,
			isStatic: f.isStatic,
			hasParams: f.params.length > 0,
			voidRet: ret === "void",
			refRet: ret.endsWith("&"),
			refBase: ret.endsWith("&") ? ret.slice(0, -1).trim() : "",
			call: invokeCall(q, f),
		};
	});
	const props = propList.map((p) => {
		const disp = p.meta.find((m) => m.key === "DisplayName")?.value ?? p.name;
		const ms = p.meta.length ? `${id}_Meta + ${moff}` : "nullptr";
		moff += p.meta.length;
		const tc = typeClassId(headers, p.type);
		const meta = (key: string) => p.meta.find(entry => entry.key === key)?.value;
		const getter = meta("Get");
		const setter = meta("Set");
		return {
			name: cppString(p.name),
			type: cppString(p.type),
			disp: cppString(disp),
			flags: p.flags.map((x) => `::NB3DProp::${x}`).join(" | ") || "0",
			ms,
			nmeta: p.meta.length,
			offset: getter || setter ? "::NB3DProperty::AccessorOffset" : `::NB3DMemberOffset(&${q}::${p.name})`,
			get: getter ? `[](void* self, void* value) { *static_cast<${p.type}*>(value) = static_cast<${q}*>(self)->${getter}(); }` : "nullptr",
			set: setter ? `[](void* self, const void* value) { static_cast<${q}*>(self)->${setter}(*static_cast<${p.type} const*>(value)); }` : "nullptr",
			count: p.count,
			typeClass: tc ? `&${tc}` : "nullptr",
		};
	});
	return {
		id,
		q,
		kind: c.kind,
		name: cppString(c.name),
		super: c.superName ? cppString(c.superName) : "nullptr",
		superType: c.superName ? `&typeid(${q}::Super)` : "nullptr",
		params,
		meta: meta.map((m) => ({ key: cppString(m.key), value: cppString(m.value) })),
		invokes: fns,
		fns,
		props,
		fnPtr: fns.length ? `${id}_Fns` : "nullptr",
		fnCount: fns.length,
		propPtr: props.length ? `${id}_Props` : "nullptr",
		propCount: props.length,
		metaPtr: c.meta.length ? `${id}_Meta` : "nullptr",
		metaCount: c.meta.length,
		resource: inherits(headers, c.superName, "Resource"),
		create: !c.meta.some(({ key, value }) => key === "Constructible" && value === "false") &&
			(inherits(headers, c.name, "Component") || inherits(headers, c.name, "Resource")),
	};
}

export function emitHeader(h: Header, outDir: string, all: Header[]) {
	if (!h.classes.length) return;
	mkdirSync(outDir, { recursive: true });
	const name = h.include.split(/[/\\]/).pop()!;
	const reflected = new Set(all.flatMap((header) => header.classes.map((c) => c.name)));
	writeIfChanged(join(outDir, name), render("header.ejs", {
		fileId: h.fileId,
		classes: h.classes.map((c) => ({ ...c, reflectedSuper: reflected.has(c.superName) })),
	}));
}

function renderOne(all: Header[], h: Header): string {
	const classes = h.classes.map((c) => classView(all, c));
	const local = new Set(classes.map((c) => c.id));
	const foreign = new Set<string>();
	for (const c of classes) {
		for (const p of c.props) {
			if (p.typeClass === "nullptr") continue;
			const id = p.typeClass.slice(1).replace(/_Class$/, "");
			if (!local.has(id)) foreign.add(id);
		}
	}
	return render("group.ejs", {
		resource: h.classes.some((c) => inherits(all, c.superName, "Resource")),
		includes: [cppString(h.path.split(sep).pop()!)],
		externs: [...foreign],
		headers: [
			{
				enums: h.enums.map((e) => ({
					id: `${h.fileId}_${e.name}`,
					name: cppString(e.name),
					names: e.values.map((v) => cppString(v.name)),
					values: e.values.map((v) => v.value),
					count: e.values.length,
					size: e.size,
				})),
				classes,
			},
		],
		regs: classes.map((c) => `${c.id}_Class`),
	});
}

export function renderGroup(headers: Header[]): string {
	return headers.map((h) => renderOne(headers, h)).join("\n");
}

export function emitUnit(all: Header[], h: Header, outDir: string): string | undefined {
	if (!h.classes.length && !h.enums.length) return;
	mkdirSync(outDir, { recursive: true });
	const name = h.include.split(/[/\\]/).pop()!.replace(/\.h$/, ".cpp.h");
	writeIfChanged(join(outDir, name), renderOne(all, h));
	return name;
}
