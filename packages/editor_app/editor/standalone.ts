import { join } from "node:path";
import { startEditor } from "./start";

const directory = import.meta.dir;
await startEditor(join(directory, "engine.node"), join(directory, "assets"), join(directory, "shaders"),
	() => import("./entry"));
