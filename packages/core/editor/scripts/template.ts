import { t } from "../i18n";
import { text } from "../text";
export const scriptSuffix = ".ts";
export const uiScriptSuffix = ".tsx";

const reservedClassNames = new Set((
	"break case catch class const continue debugger default delete do else enum export extends false finally for " +
	"function if import in instanceof new null return super switch this throw true try typeof var void while with " +
	"await yield implements interface let package private protected public static eval arguments " +
	"any bigint boolean never number object string symbol undefined unknown"
).split(" "));

export function scriptTemplate(fileName: string) {
	const isUI = fileName.toLowerCase().endsWith(uiScriptSuffix);
	const name = fileName.slice(0, -(isUI ? uiScriptSuffix : scriptSuffix).length);
	if ((!isUI && !fileName.toLowerCase().endsWith(scriptSuffix)) ||
		!/^[$_\p{ID_Start}][$_\u200c\u200d\p{ID_Continue}]*$/u.test(name) || reservedClassNames.has(name)) {
		throw new Error(t(text.invalidScriptClassName));
	}
	const sdk = name === "Vibe" ? "VibeScript" : "Vibe";
	const solid = name === "Solid" ? "UI" : "Solid";
	if (isUI) return `import * as ${sdk} from "vibe:script";
import * as ${solid} from "solid-js";

@${sdk}.VibeComponent()
export class ${name} implements ${sdk}.GameScript {
	render() {
		const [count, setCount] = ${solid}.createSignal(0);
		return <div style={{ "align-items": "center", padding: "24px" }}>
			<button style={{ padding: "10px" }} onClick={() => setCount(value => value + 1)}>{"Count · " + count()}</button>
		</div>;
	}
}
`;
	return `import * as ${sdk} from "vibe:script";

@${sdk}.VibeComponent()
export class ${name} implements ${sdk}.GameScript {
	onStart(context: ${sdk}.ScriptContext) {
	}

	onUpdate(deltaTime: number, context: ${sdk}.ScriptContext) {
	}

	onExit(context: ${sdk}.ScriptContext) {
	}
}
`;
}
