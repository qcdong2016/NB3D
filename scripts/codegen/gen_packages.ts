import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { NativePackage, PackageContext } from "../native";

export interface Package {
	name: string;
	config: NativePackage;
	ctx: PackageContext;
}

export async function loadPackages(entry: string, target: string): Promise<Package[]> {
	const ordered: Package[] = [];
	const visited = new Set<string>();

	async function visit(name: string): Promise<void> {
		// Packages share one target. Mark before descending to break the core/ui cycle.
		if (visited.has(name)) return;
		if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(name)) throw new Error(`Invalid package name: ${name}`);
		visited.add(name);
		const dir = resolve("packages", name);
		const { default: config }: { default: NativePackage } = await import(pathToFileURL(resolve(dir, "build.ts")).href);
		for (const link of config.links.flat()) {
			if (typeof link === "string") await visit(link);
		}
		ordered.push({ name, config, ctx: { listDir: dir.replaceAll("\\", "/"), target } });
	}

	await visit(entry);
	return ordered;
}

export function packageHeader(packages: readonly Package[]): string {
	return [
		"#pragma once",
		"class App;",
		...packages.map(({ name }) => `void ${name}_init(App&);`),
		"",
		"inline constexpr void (*packageInitializers[])(App&) = {",
		...packages.map(({ name }) => `\t${name}_init,`),
		"};",
		"",
	].join("\n");
}

export function generatePackages(packages: readonly Package[]): string[] {
	const lines: string[] = [];
	for (const { name, config, ctx } of packages) {
		const { target } = ctx;
		lines.push(`# ${name}/build.ts`);
		function argument(value: string): string {
			return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
		}
		function emitList(command: string, values: readonly string[]): void {
			if (values.length) lines.push(`${command}(${target} PRIVATE\n  ${values.map(argument).join("\n  ")})`);
		}
		const absolute = (file: string) => resolve(ctx.listDir, file).replaceAll("\\", "/");
		emitList("target_sources", config.sources.flat().map(absolute));
		emitList("target_include_directories", config.includes.map(absolute));
		const defines = (config.defines ?? []).flat().map(define => {
			if (typeof define === "string") return define;
			const { name, description, default: enabled } = define;
			lines.push(`option(${name} ${argument(description)} ${enabled ? "ON" : "OFF"})`);
			return `${name}=$<BOOL:\${${name}}>`;
		});
		emitList("target_compile_definitions", defines);
		for (const link of config.links.flat()) {
			if (typeof link === "function") lines.push(...link(ctx));
		}
		emitList("target_link_libraries", [
			...(config.frameworks ?? []).flat().map(framework => `-framework ${framework}`),
			...(config.libraries ?? []).flat(),
		]);
		emitList("target_link_options", (config.linkOptions ?? []).flat());
		lines.push("");
	}

	return lines;
}
