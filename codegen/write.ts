import { existsSync, readFileSync, writeFileSync } from "node:fs";

// Preserve timestamps so running the pre-build callbacks does not force recompilation.
export function writeIfChanged(path: string, content: string): void {
	if (!existsSync(path) || readFileSync(path, "utf8") !== content) writeFileSync(path, content);
}
