import { writeIfChanged } from "./write";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ejs from "ejs";
import { collectSources } from "./parser.ts";

const views = join(dirname(fileURLToPath(import.meta.url)), "data");
const exts = new Set([".h", ".hpp", ".hh", ".cpp", ".cc", ".cxx"]);

function cString(buf: Uint8Array): string {
	let s = '"';
	for (const b of buf) {
		if (b === 0x22) s += '\\"';
		else if (b === 0x5c) s += "\\\\";
		else if (b === 0x0a) s += "\\n";
		else if (b === 0x0d) s += "\\r";
		else if (b === 0x09) s += "\\t";
		else if (b >= 0x20 && b < 0x7f) s += String.fromCharCode(b);
		else s += "\\" + b.toString(8).padStart(3, "0");
	}
	return s + '"';
}

export function emitEmbed(roots: string[], outDir: string) {
	const byFile = new Map<string, { name: string; spec: string }[]>();
	const re = /EMBED\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*,\s*"([^"]*)"\s*\)/g;
	const seen = new Set<string>();
	for (const root of roots) {
		for (const file of collectSources(root, exts)) {
			const text = readFileSync(file, "utf8");
			for (const m of text.matchAll(re)) {
				if (text.slice(Math.max(0, m.index! - 16), m.index).includes("#define")) continue;
				if (seen.has(m[1])) throw new Error(`EMBED ${m[1]} duplicated`);
				seen.add(m[1]);
				const list = byFile.get(file) ?? [];
				list.push({ name: m[1], spec: m[2] });
				byFile.set(file, list);
			}
		}
	}
	mkdirSync(outDir, { recursive: true });
	const tpl = readFileSync(join(views, "embed.ejs"), "utf8");
	for (const [file, hits] of byFile) {
		const blobs = new Map<string, string>();
		const symbols = hits.map((h) => {
			const abs = isAbsolute(h.spec) ? h.spec : join(dirname(file), h.spec);
			if (!existsSync(abs)) throw new Error(`EMBED ${h.name}: ${h.spec} (${file})`);
			let id = blobs.get(abs);
			if (!id) {
				id = `b${blobs.size}`;
				blobs.set(abs, id);
			}
			const base = basename(h.spec.split(sep).join("/"));
			return { name: h.name, id, base: cString(new TextEncoder().encode(base)) };
		});
		const files = [...blobs.entries()].map(([abs, id]) => ({ id, text: cString(readFileSync(abs)) }));
		const src = ejs.render(tpl, { files, symbols }, { filename: join(views, "embed.ejs"), escape: (s: string) => s });
		const stem = basename(file).replace(/\.[^.]+$/, "");
		writeIfChanged(join(outDir, `${stem}.embed.h`), src);
	}
}
