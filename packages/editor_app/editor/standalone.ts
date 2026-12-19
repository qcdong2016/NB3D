import { dirname, join } from "node:path";
import { startEditor } from "./start";

const directory = import.meta.env.MODE === "embedded" ? dirname(process.execPath) : import.meta.dir;
await startEditor(join(directory, "engine.node"), join(directory, "assets"),
	() => import("./entry"));
