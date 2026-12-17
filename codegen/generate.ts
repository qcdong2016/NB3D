import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { emitJsBind } from "./gen_bind.ts";
import { emitEmbed } from "./gen_embed.ts";
import { emitHeader, emitUnit, renderGroup } from "./gen_reflect.ts";
import { collectDir, parseHeaderText, type Header } from "./parser.ts";

export { parseHeaderText, emitHeader, renderGroup };

if (import.meta.main) {
	const typesOnly = process.argv[2] === "--types-only";
	const args = process.argv.slice(typesOnly ? 3 : 2);
	const outDir = args[0];
	const roots = args.slice(1);
	if (!outDir || !roots.length) {
		console.error("usage: generate.ts [--types-only] <out> <src>...");
		process.exit(1);
	}
	if (typesOnly) {
		emitJsBind(outDir, roots.flatMap(collectDir), true);
		process.exit(0);
	}
	mkdirSync(outDir, { recursive: true });
	const reflect: Header[] = [];
	const bind: Header[] = [];
	const embedRoots: string[] = [];
	const engineHeaders = new Set<Header>();
	for (const root of roots) {
		const found = collectDir(root);
		bind.push(...found);
		reflect.push(...found);
		if (statSync(root).isDirectory()) {
			embedRoots.push(root);
			for (const header of found) engineHeaders.add(header);
		}
	}
	const units: string[] = [];
	for (const h of reflect) {
		emitHeader(h, outDir, reflect);
		const unit = emitUnit(reflect, h, outDir);
		if (unit && engineHeaders.has(h)) units.push(unit);
	}
	writeFileSync(join(outDir, "reflect.cpp"), units.map((n) => `#include "${n}"\n`).join(""));
	emitJsBind(outDir, bind);
	emitEmbed(embedRoots, outDir);
}
