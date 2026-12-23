import { writeIfChanged } from "./write";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { addCustomCommand, runCustomCommands } from "./custom-command";
import { configureProject, dxcFiles, generateProject, packageScripts, project } from "./gen_cmake";
import { generateManifest } from "./gen_vcpkg";
import { ports } from "../packages/native";
import { emitJsBind } from "./gen_bind.ts";
import { emitEmbed } from "./gen_embed.ts";
import { emitHeader, emitUnit, renderGroup } from "./gen_reflect.ts";
import { collectDir, parseHeaderText, type Header } from "./parser.ts";

export { parseHeaderText, emitHeader, renderGroup };

export function generate(outDir: string, roots: string[]): void {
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
	writeIfChanged(join(outDir, "reflect.cpp"), units.map((n) => `#include "${n}"\n`).join(""));
	emitJsBind(bind, outDir);
	emitEmbed(embedRoots, outDir);
}

addCustomCommand("before", ({ buildDir }) => {
	generate(join(buildDir, "generated"), [resolve("packages")]);
});

addCustomCommand("after", ({ dxcDir, binDir }) => {
	if (!dxcDir) return;
	for (const file of dxcFiles) {
		const from = join(dxcDir, file);
		const to = join(binDir, file);
		if (!existsSync(to) || !Bun.deepEquals(readFileSync(from), readFileSync(to))) copyFileSync(from, to);
	}
});

async function main(): Promise<void> {
	const [command, buildDir, dxcDir = ""] = Bun.argv.slice(2);
	if (command === "--types-only") {
		emitJsBind(collectDir(resolve("packages")));
		return;
	}
	if (command === "configure" && buildDir) {
		await configureProject(buildDir);
		return;
	}

	// Import each package once to register both its ports and its build callbacks.
	for (const script of packageScripts()) await import(pathToFileURL(script).href);
	if (!command || command === "manifest") {
		generateManifest(project.name.toLowerCase(), project.version, ports);
		if (command === "manifest") return;
		generateProject();
		emitJsBind(collectDir(resolve("packages")));
	} else if ((command === "before" || command === "after") && buildDir) {
		await runCustomCommands(command, { buildDir, binDir: join(buildDir, "bin"), dxcDir });
	} else {
		throw new Error("Expected --types-only, manifest or configure|before|after <buildDir> [dxcDir]");
	}
}

if (import.meta.main) await main();
