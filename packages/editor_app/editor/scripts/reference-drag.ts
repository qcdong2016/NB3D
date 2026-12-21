import { dragFormat } from "../ui/drag";
import type { ScriptReference } from "./references";

export const scriptReferenceFormat = dragFormat<ScriptReference>("application/x-nb3d-scene-reference");
