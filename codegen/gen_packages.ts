import { basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { NativePackage, PackageContext } from "../packages/native";

export async function generatePackages(scripts: readonly string[], target: string): Promise<string[]> {
	const packages = new Map<string, { config: NativePackage; ctx: PackageContext }>();
	for (const script of scripts) {
		const dir = dirname(script);
		const { default: config } = await import(pathToFileURL(script).href);
		packages.set(basename(dir), { config, ctx: { listDir: dir.replaceAll("\\", "/"), target } });
	}

	const lines: string[] = [];
	const visited = new Set<string>();

	function emit(name: string, parent?: string): void {
		// Packages share one target, so mutual references (core and ui) are valid.
		if (visited.has(name)) return;
		visited.add(name);
		const pkg = packages.get(name);
		if (!pkg) throw new Error(`${parent}/build.ts links unknown package "${name}"`);

		const { config, ctx } = pkg;
		const links = config.links.flat();
		for (const link of links) {
			if (typeof link === "string") emit(link, name);
		}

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
		for (const link of links) {
			if (typeof link === "function") lines.push(...link(ctx));
		}
		emitList("target_link_libraries", [
			...(config.frameworks ?? []).flat().map(framework => `-framework ${framework}`),
			...(config.libraries ?? []).flat(),
		]);
		emitList("target_link_options", (config.linkOptions ?? []).flat());
		lines.push("");
	}

	for (const name of packages.keys()) emit(name);
	return lines;
}
