import { For } from "solid-js";
import { VibeComponent, type GameScript, type ScriptContext } from "vibe:script";
import { Action, Back, row } from "../Common";
import { setTimeScale, timeScale } from "./LightMotion";

@VibeComponent({ id: "light-controls", label: "光轨控制台" })
export class Controls implements GameScript {
	render({ openScene }: ScriptContext) {
		return <div id="light-controls" style={{ ...row, "justify-content": "space-between", "overflow-x": "auto", gap: "6px", padding: "8px" }}>
			<Back openScene={openScene} />
			<div aria-label="灯光速度" style={{ ...row, gap: "4px" }}>
				<For each={[0, 0.5, 1, 2]}>{scale =>
					<Action id={"speed-" + scale} label={scale === 0 ? "静止" : scale + "×"}
						active={timeScale() === scale} click={() => setTimeScale(scale)} />
				}</For>
			</div>
		</div>;
	}
}
