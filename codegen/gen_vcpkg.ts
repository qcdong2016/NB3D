import type { Port } from "../packages/native";
import { writeIfChanged } from "./write";

export function generateManifest(name: string, version: string, ports: readonly Port[]): void {
	// Keep platform-specific features scoped to the platforms that requested them.
	const merged = new Map<string, { name: string; platform?: string; defaults: boolean; features: Set<string> }>();
	for (const port of ports) {
		const key = JSON.stringify([port.name, port.platform]);
		const entry = merged.get(key) ?? {
			name: port.name, platform: port.platform, defaults: false, features: new Set<string>(),
		};
		entry.defaults ||= port.defaultFeatures !== false;
		for (const feature of port.features ?? []) entry.features.add(feature);
		merged.set(key, entry);
	}

	const dependencies = [...merged.values()].map(({ name, platform, defaults, features }) => {
		if (!platform && defaults && !features.size) return name;
		return {
			name,
			platform,
			"default-features": defaults ? undefined : false,
			features: features.size ? [...features] : undefined,
		};
	});
	const manifest = { name, "version-string": version, dependencies };
	writeIfChanged("vcpkg.json", JSON.stringify(manifest, null, 2) + "\n");
}
