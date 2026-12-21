export function basename(path: string) {
	return path.slice(path.lastIndexOf("/") + 1);
}

export function parentPath(path: string) {
	return path.slice(0, path.lastIndexOf("/"));
}

export function readJson(path: string): unknown {
	try { return JSON.parse(Filesystem.readText(path)); }
	catch { return undefined; }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function writeText(path: string, value: string) {
	const temporary = path + ".tmp-" + Filesystem.randomToken();
	try {
		return Filesystem.writeText(temporary, value) &&
			Filesystem.rename(temporary, path);
	} finally {
		Filesystem.remove(temporary);
	}
}

export function writeJson(path: string, value: unknown) {
	return writeText(path, JSON.stringify(value, null, 2) + "\n");
}
