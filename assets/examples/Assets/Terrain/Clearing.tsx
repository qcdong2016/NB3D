import { createSignal, For } from "solid-js";
import { VibeComponent, type GameScript, type ScriptContext } from "vibe:script";
import { Action, Back, row } from "../Common";

const views = [
	{ label: "全景", eye: [0, 7, -13], target: [0, 0.65, 0] },
	{ label: "林间", eye: [1, 1.8, -6], target: [1.5, 0.65, 1] },
	{ label: "俯视", eye: [0, 17, -1], target: [0, 0, 0] },
] as const;

@VibeComponent({ label: "林间小径视角" })
export class Clearing implements GameScript {
	render({ camera, openScene }: ScriptContext) {
		const [selected, setSelected] = createSignal(0);
		function switchView(index: number) {
			const view = views[index];
			camera.getNode()?.lookAt(new Vector3(...view.eye), new Vector3(...view.target));
			setSelected(index);
		}
		switchView(0);
		return <div style={{ ...row, "justify-content": "space-between", "overflow-x": "auto", padding: "8px" }}>
			<Back openScene={openScene} />
			<div aria-label="地形视角" style={{ ...row, gap: "4px" }}>
				<For each={views}>{(view, i) => <Action id={"terrain-view-" + i()} label={view.label}
					active={selected() === i()} click={() => switchView(i())} />}</For>
			</div>
		</div>;
	}
}
