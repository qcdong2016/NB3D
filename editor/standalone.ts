import { join } from "node:path";
import { startEditor } from "./runtime/start";

const directory = import.meta.dir;
await startEditor(join(directory, "engine.node"), join(directory, "assets"), join(directory, "shaders"),
	() => import("./main"));
