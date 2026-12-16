import { For } from "solid-js";
import { VibeComponent, type GameScript, type ScriptContext } from "vibe:script";
import { Action, Back, row } from "../Common";
import { setTimeScale, timeScale } from "./LightMotion";

@VibeComponent({ id: "light-controls", label: "光轨控制台" })
export class Controls implements GameScript {
	render({ openScene }: ScriptContext) {
		return <div id="light-controls" style={{ ...row, "justify-content": "space-between", padding: "16px" }}>
			<Back openScene={openScene} />
			<div style={row}>
				<span style={{ color: "#d1e1fa" }}>灯光速度</span>
				<For each={[0, 0.5, 1, 2]}>{scale =>
					<Action id={"speed-" + scale} label={scale === 0 ? "静止" : scale + "×"}
						active={timeScale() === scale} click={() => setTimeScale(scale)} />
				}</For>
			</div>
		</div>;
	}
}
