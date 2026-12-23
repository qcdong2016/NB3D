import { writeIfChanged } from "./write";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadPackages, packageHeader, type Package } from "./gen_packages";
import { addCustomCommand, runCustomCommands } from "./custom-command";
import { configureProject, dxcFiles, generateProject, project, target } from "./gen_cmake";
import { generateManifest } from "./gen_vcpkg";
import { ports } from "../native";
import { emitJsBind } from "./gen_bind.ts";
import { emitEmbed } from "./gen_embed.ts";
import { emitHeader, emitUnit, renderGroup } from "./gen_reflect.ts";
import { collectDir, parseHeaderText, type Header } from "./parser.ts";

export { parseHeaderText, emitHeader, renderGroup };

function headers(packages: readonly Package[]): Header[] {
	return packages.flatMap(({ ctx }) => collectDir(join(ctx.listDir, "native"), resolve("packages")));
}

function generate(outDir: string, packages: readonly Package[]): void {
	mkdirSync(outDir, { recursive: true });
	writeIfChanged(join(outDir, "packages.generated.h"), packageHeader(packages));
	const reflect = headers(packages);
	const units: string[] = [];
	for (const h of reflect) {
		emitHeader(h, outDir, reflect);
		const unit = emitUnit(reflect, h, outDir);
		if (unit) units.push(unit);
	}
	writeIfChanged(join(outDir, "reflect.cpp"), units.map(n => `#include "${n}"\n`).join(""));
	emitJsBind(reflect, outDir);
	emitEmbed(packages.map(({ ctx }) => join(ctx.listDir, "native")), outDir);
}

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
	let packages: Package[];
	addCustomCommand("before", ({ buildDir }) => generate(join(buildDir, "generated"), packages));
	packages = await loadPackages(project.entry, target);
	if (command === "--types-only") {
		emitJsBind(headers(packages));
		return;
	}
	if (command === "configure" && buildDir) {
		configureProject(buildDir, packages);
		return;
	}

	if (!command || command === "manifest") {
		generateManifest(project.name.toLowerCase(), project.version, ports);
		if (command === "manifest") return;
		generateProject();
		emitJsBind(headers(packages));
	} else if ((command === "before" || command === "after") && buildDir) {
		await runCustomCommands(command, { buildDir, binDir: join(buildDir, "bin"), dxcDir });
	} else {
		throw new Error("Expected --types-only, manifest or configure|before|after <buildDir> [dxcDir]");
	}
}

if (import.meta.main) await main();
