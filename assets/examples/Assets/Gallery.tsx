import { createSignal, For } from "solid-js";
import { VibeComponent, type GameScript, type ScriptContext } from "vibe:script";
import { Action, row, screen } from "./Common";

const examples = [
	{
		id: "lights", number: "01", title: "多灯光运动", category: "3D 场景",
		description: "查看多盏方向光、点光源和聚光灯以不同速度旋转、移动和变亮。",
		scene: "res://Assets/MovingLights/LightStage.scene",
	},
	{
		id: "grid", number: "02", title: "SolidJS 网格交互", category: "SolidJS UI",
		description: "体验 SolidJS 编写的网格点击交互、关卡切换和步数统计。",
		scene: "res://Assets/StarGrid/StarGrid.scene",
	},
	{
		id: "physics", number: "03", title: "刚体与碰撞器", category: "Jolt Physics",
		description: "调整相机视角并沿当前视线发射球体，观察它们与平台物体的碰撞。",
		scene: "res://Assets/Physics/Physics.scene",
	},
	{
		id: "block-jump", number: "04", title: "方块跳跃寻星", category: "平台跳跃",
		description: "操控方块角色跳过圆角地砖平台，收集金币与星星，看看能不能抵达终点。",
		scene: "res://Assets/BlockJump/BlockJump.scene",
	},
] as const;

@VibeComponent({ id: "gallery", label: "功能示例列表" })
export class Gallery implements GameScript {
	render({ openScene }: ScriptContext) {
		const [selected, setSelected] = createSignal<(typeof examples)[number]>(examples[0]);
		return <div id="gallery" style={screen}>
			<div style={{ "flex-grow": 1 }} />
			<div style={{ width: "92%", "max-width": "720px", padding: "16px", gap: "18px" }}>
				<span style={{ "font-size": "13px", color: "#80e8d3" }}>VIBE  /  EXAMPLES</span>
				<span style={{ "font-size": "32px" }}>功能示例</span>
				<div style={{ gap: "8px" }} aria-label="示例列表">
					<For each={examples}>{example => {
						const active = () => selected().id === example.id;
						return <button id={`select-${example.id}`} aria-pressed={active()}
							onClick={() => setSelected(example)}
							style={{
								...row, width: "100%", padding: "13px", "border-radius": "9px",
								"background-color": active() ? "#20344a" : "#131e33",
								"border-color": active() ? "#80e8d3" : "#2a3c58",
								"justify-content": "space-between",
							}}>
							<span style={{ color: "#80e8d3", "font-size": "13px" }}>{example.number}</span>
							<span style={{ "flex-grow": 1, "text-align": "left", "font-size": "17px" }}>{example.title}</span>
							<span style={{ color: "#91a8c5", "font-size": "13px" }}>{example.category}</span>
						</button>;
					}}</For>
				</div>
				<div id="example-description" style={{
					"flex-direction": "column", gap: "8px", padding: "16px", "border-radius": "10px",
					"background-color": "#101a2b", "border-color": "#263752",
				}}>
					<span style={{ color: "#91a8c5", "font-size": "13px" }}>{selected().category}</span>
					<span style={{ "font-size": "21px" }}>{selected().title}</span>
					<span style={{ color: "#bdcbe0", "font-size": "14px" }}>{selected().description}</span>
					<div style={{ ...row, "justify-content": "flex-end", "margin-top": "6px" }}>
						<Action id="start-example" label="开始" active click={() => openScene(selected().scene)} />
					</div>
				</div>
			</div>
			<div style={{ "flex-grow": 1 }} />
		</div>;
	}
}
