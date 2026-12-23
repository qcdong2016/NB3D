export interface PackageContext {
	readonly listDir: string;
	readonly target: string;
}

export type CMake = (ctx: PackageContext) => readonly string[];

type Entry<T> = T | readonly T[];
type Link = string | CMake;
type Define = string | { name: string; description: string; default: boolean };

// Use the target platform and compiler detected by CMake, including for cross builds.
export function isMSVC(): boolean {
	return Bun.env.NB3D_MSVC === "1";
}

export function isApple(): boolean {
	return Bun.env.NB3D_APPLE === "1";
}

export function isWindows(): boolean {
	return Bun.env.NB3D_WIN32 === "1";
}

export function when<T extends [Link | Define, ...(Link | Define)[]]>(condition: boolean, ...items: T): readonly T[number][] {
	return condition ? items : [];
}

export interface NativePackage {
	/** Paths are relative to this package's build.ts. */
	sources: readonly Entry<string>[];
	includes: readonly string[];
	/** Package names share the engine target. Callbacks emit literal CMake lines. */
	links: readonly Entry<Link>[];
	/** Literal NAME or NAME=value, or a boolean build option emitted as 0 or 1. */
	defines?: readonly Entry<Define>[];
	frameworks?: readonly Entry<string>[];
	libraries?: readonly Entry<string>[];
	linkOptions?: readonly Entry<string>[];
}

// vcpkg evaluates triplet expressions before CMake detects the compiler.
export enum Platfrom {
	Msvc = "windows & !mingw",
	Windows = "windows",
}

const matches: Record<Platfrom, () => boolean> = {
	[Platfrom.Msvc]: isMSVC,
	[Platfrom.Windows]: isWindows,
};

export interface Port {
	name: string;
	features?: readonly string[];
	defaultFeatures?: boolean;
	platform?: Platfrom;
}

type VcpkgOptions = Omit<Port, "platform"> & (
	| { cmake?: string; targets?: string | readonly string[]; header?: never }
	| { header: string; cmake?: never; targets?: never }
);

type VcpkgLink = CMake & { platfrom(platform: Platfrom): CMake };

const registeredPorts: Port[] = [];
export const ports: readonly Port[] = registeredPorts;

export function vcpkg(options: VcpkgOptions): VcpkgLink {
	const { name, features, defaultFeatures } = options;
	const port: Port = { name, features, defaultFeatures };
	registeredPorts.push(port);
	const emit = portCommands(options);
	return Object.assign(emit, {
		platfrom(platform: Platfrom): CMake {
			port.platform = platform;
			return ctx => matches[platform]() ? emit(ctx) : [];
		},
	});
}

function portCommands(options: VcpkgOptions): CMake {
	const { name } = options;
	if (options.header !== undefined) {
		const variable = name.toUpperCase().replaceAll("-", "_") + "_INCLUDE_DIR";
		return ({ target }) => [
			`find_path(${variable} NAMES ${options.header} REQUIRED)`,
			`target_include_directories(${target} SYSTEM PRIVATE "\${${variable}}")`,
		];
	}

	const { cmake = name, targets } = options;
	return ({ target }) => {
		const lines = [`find_package(${cmake} CONFIG REQUIRED)`];
		const libraries = typeof targets === "string" ? [targets] : targets;
		if (libraries?.length) lines.push(`target_link_libraries(${target} PRIVATE ${libraries.join(" ")})`);
		return lines;
	};
}
