import { VibeComponent, VibeProperty, type GameScript, type ScriptContext } from "vibe:script";
import { Action, Back, row } from "../Common";

@VibeComponent({ label: "导航巡逻" })
export class Patrol implements GameScript {
	@VibeProperty(NavMeshAgent, { label: "巡逻员" })
	agent: NavMeshAgent | null = null;

	private target = 6;

	private go(x: number) {
		if (!this.agent) return;
		this.target = x;
		this.agent.isStopped = false;
		if (!this.agent.setDestination(new Vector3(x, 0, 0))) throw new Error("无法到达巡逻点，请检查导航网格。");
	}

	onStart() { this.go(6); }

	onUpdate() {
		if (this.agent && !this.agent.hasPath && !this.agent.isStopped) this.go(-this.target);
	}

	render({ openScene }: ScriptContext) {
		return <div style={{ ...row, gap: "8px", padding: "10px" }}>
			<Back openScene={openScene} />
			<Action id="patrol-left" label="前往左侧" click={() => this.go(-6)} />
			<Action id="patrol-right" label="前往右侧" click={() => this.go(6)} />
			<Action id="patrol-stop" label="暂停 / 继续" click={() => {
				if (this.agent) this.agent.isStopped = !this.agent.isStopped;
			}} />
		</div>;
	}
}
