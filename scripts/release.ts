import { join } from "node:path";

const targets = {
	"mac-arm64": { platform: "darwin", arch: "arm64", triplet: "vibe-arm64-osx" },
	"mac-x64": { platform: "darwin", arch: "x86_64", triplet: "vibe-x64-osx" },
	"windows-x64": { platform: "win32", arch: "x64", triplet: "x64-windows" },
} as const;

const [name, ...options] = Bun.argv.slice(2);
if (!Object.hasOwn(targets, name)) throw new Error("Choose one of: " + Object.keys(targets).join(", "));
const { platform, arch, triplet } = targets[name as keyof typeof targets];
if (process.platform !== platform) throw new Error(`Release ${name} must be built on ${platform}`);

const root = join(import.meta.dir, "..");
const build = join(root, "build-release-" + name);
const cmake = process.env.CMAKE ?? "cmake";
const macOptions = platform === "darwin" ? [
	"-DCMAKE_OSX_ARCHITECTURES=" + arch,
	"-DCMAKE_OSX_DEPLOYMENT_TARGET=26.0",
	"-DVCPKG_OVERLAY_TRIPLETS=" + join(root, "cmake/triplets"),
] : [];

function run(args: string[]) {
	const result = Bun.spawnSync([cmake, ...args], { cwd: root, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
	if (result.exitCode !== 0) process.exit(result.exitCode ?? 1);
}

run(["--preset", "ninja", "-B", build, "-DVCPKG_TARGET_TRIPLET=" + triplet, ...macOptions, ...options]);
run(["--build", build, "--config", "Release", "--target", "package-editor"]);
