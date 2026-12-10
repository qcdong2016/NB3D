import { startEditor } from "./runtime/start";

declare const process: { execPath: string; platform: string };

const executable = process.execPath;
const directory = executable.slice(0, executable.lastIndexOf(process.platform === "win32" ? "\\" : "/") + 1);
await startEditor(directory + "engine.node", directory + "assets", directory + "shaders", () => import("./main"));
