import { NB3DComponent, type GameScript, type ScriptContext } from "nb3d:script";

@NB3DComponent({ label: "百组粒子压力测试" })
export class StressGrid implements GameScript {
	onStart({ node }: ScriptContext) {
		const first = node.child(0)!;
		const template = first.component(0);
		if (!(template instanceof ParticleSystem)) throw new Error("缺少粒子系统模板");
		const properties = first.componentProperties(0);
		for (let i = 1; i < 100; i++) {
			const cell = new Node();
			cell.setName(`星云 ${i + 1}`);
			cell.position = new Vector3((i % 10 - 4.5) * 0.5, (4.5 - Math.floor(i / 10)) * 0.36, 0);
			const system = cell.createComponent(ParticleSystem);
			if (!system || !cell.setComponentProperties(0, properties)) throw new Error("无法创建粒子系统");
			system.randomSeed = template.randomSeed + i;
			node.addChild(cell);
		}
	}
}
