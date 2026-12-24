import { createSignal, For } from "solid-js";
import { NB3DComponent, type GameScript, type ScriptContext } from "nb3d:script";
import { row, screen } from "./Common";

const examples = [
	{
		id: "atelier", title: "釉与金", category: "PBR · 法线贴图 · SSAO", color: "#68dfc7",
		icon: ["01110", "01010", "11011", "10001", "01110"],
		description: "让光线扫过刻纹青釉、白瓷与锤纹铜。比较前排镜银和磨砂银的高光，观察器皿与底座交界处的阴影。",
		controls: "暂停移动光源，分别切换 SSAO、法线贴图、金属度和磨砂效果。",
		scene: "res://Assets/Atelier/Atelier.scene",
	},
	{
		id: "lights", title: "星环光场", category: "HDR · Tone Mapping · Bloom", color: "#ffce77",
		icon: ["00100", "10101", "01110", "10101", "00100"],
		description: "三颗发光星体绕过金色星环。对比直出、色调映射和泛光，观察亮部的颜色与光晕。",
		controls: "点「静止」定格灯光，切换渲染模式或调节曝光。",
		scene: "res://Assets/MovingLights/LightStage.scene",
	},
	{
		id: "grid", title: "SolidJS 网格交互", category: "解谜游戏", color: "#80e8d3",
		icon: ["10101", "00000", "10101", "00000", "10101"],
		description: "用尽量少的步数点亮九宫格。每次翻转都会影响相邻方格，四关各有不同的初始布局。",
		controls: "点击方格，同时翻转它和上下左右的邻格。",
		scene: "res://Assets/StarGrid/StarGrid.scene",
	},
	{
		id: "navigation", title: "绕障巡逻", category: "Recast Navigation", color: "#59d6ee",
		icon: ["01000", "01011", "01010", "11010", "00010"],
		description: "观察巡逻员在两个端点间穿过交错的墙体。选中场景根节点可在编辑器查看导航网格。",
		controls: "点击左右巡逻点按钮可中途改变路线，或暂停移动。",
		scene: "res://Assets/Navigation/Navigation.scene",
	},
	{
		id: "physics", title: "刚体与碰撞器", category: "Jolt Physics", color: "#91baff",
		icon: ["01100", "11110", "01100", "00001", "11111"],
		description: "向平台上的球体、方块和胶囊发射小球，观察不同形状的刚体碰撞、滚动和倾倒。",
		controls: "用 WASD 或方向键瞄准，点击「发射球体」。",
		scene: "res://Assets/Physics/Physics.scene",
	},
	{
		id: "block-jump", title: "方块跳跃寻星", category: "平台跳跃", color: "#ffab93",
		icon: ["00100", "11111", "01110", "01010", "10001"],
		description: "在草地、泥土和石材平台之间跳跃，收集沿途的金色星币。掉下平台会回到起点。",
		controls: "用 WASD 或方向键移动，按空格键跳跃。",
		scene: "res://Assets/BlockJump/BlockJump.scene",
	},
	{
		id: "forest", title: "云杉林海", category: "大场景 · LODGroup", color: "#71dfae",
		icon: ["00100", "01110", "10101", "11111", "10101"],
		description: "沿土径跑向山溪，穿过 44,357 棵云杉。草丛、溪石、断岩和三种树形都随屏幕占比切换三级细节。",
		controls: "WASD 跑动，Shift 冲刺，空格跳跃。右键拖动或 Q/E 转向，滚轮缩放，B 返回。",
		scene: "res://Assets/Forest/Forest.scene",
	},
	{
		id: "particles", title: "粒子特效", category: "八种特效与压力测试", color: "#ffbb73",
		icon: ["01001", "00100", "10101", "01110", "00100"],
		description: "从篝火、烟雾和爆炸到萤火虫、雨雪、喷泉与移动火星，观察粒子随时间变化的颜色、大小和轨迹。",
		controls: "选择「10 万粒子」或「100 × 1000」，比较相同粒子总量下单个与多个系统的帧耗时。",
		scene: "res://Assets/Particles/Particles.scene",
	},
] as const;

type Example = (typeof examples)[number];

function ExampleRow(props: { item: Example; active: boolean; select: () => void }) {
	const [hover, setHover] = createSignal(false);
	const item = props.item;
	return <button id={`select-${item.id}`} aria-pressed={props.active} onClick={props.select}
		onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
		style={{
			...row, width: "100%", "min-height": "52px", "flex-shrink": 0, padding: "12px", gap: "12px",
			"border-width": "1px", "border-radius": "9px",
			"background-color": props.active ? item.color + "19" : hover() ? "#1c293d" : "#101929",
			"border-color": props.active ? item.color : hover() ? "#354862" : "#101929",
		}}>
		<div aria-hidden="true" style={{ gap: "1px" }}>
			<For each={item.icon}>{line => <div style={{ ...row, gap: "1px" }}>
				<For each={line.split("")}>{pixel =>
					<div style={{ width: "3px", height: "3px", "background-color": pixel === "1" ? item.color : "#00000000" }} />
				}</For>
			</div>}</For>
		</div>
		<span style={{ "flex-shrink": 1, "white-space": "normal", "font-size": "15px",
			color: props.active ? item.color : "#d5dfef" }}>{item.title}</span>
	</button>;
}

@NB3DComponent({ label: "功能示例列表" })
export class Gallery implements GameScript {
	render({ openScene }: ScriptContext) {
		const [index, setIndex] = createSignal(0);
		const selected = () => examples[index()];
		const [hover, setHover] = createSignal(false);
		return <div id="gallery" style={{ ...screen, "overflow-y": "hidden", "justify-content": "center", "background-color": "#090f1b" }}>
			<div style={{ width: "94%", "max-width": "880px", "max-height": "100%", gap: "10px", padding: "8px" }}>
				<div style={{ ...row, gap: "14px" }}>
					<span style={{ "font-size": "26px" }}>功能示例</span>
					<div style={{ "flex-grow": 1, height: "1px", "background-color": "#28354b" }} />
					<span style={{ "font-size": "12px", color: "#899bb6" }}>NB3D  /  EXAMPLES</span>
				</div>
				<div style={{ ...row, "align-items": "stretch", "flex-shrink": 1, "min-height": 0, gap: "12px" }}>
					<div id="example-list" aria-label="示例列表" style={{ width: "36%", "overflow-y": "auto", gap: "5px", padding: "8px",
						"border-radius": "14px", "background-color": "#101929" }}>
						<For each={examples}>{(item, i) =>
							<ExampleRow item={item} active={index() === i()} select={() => setIndex(i())} />
						}</For>
					</div>
					<div id="example-description" style={{
						width: "0px", "flex-grow": 1, padding: "12px", gap: "6px", "border-radius": "14px",
						"background-color": "#142035", "border-color": "#263650", "border-width": "1px",
					}}>
						<div style={{ ...row, "justify-content": "space-between" }}>
							<span style={{ color: selected().color, "font-size": "13px" }}>{selected().category}</span>
							<span style={{ color: "#91a4be", "font-size": "12px" }}>
								{`${String(index() + 1).padStart(2, "0")}  /  ${String(examples.length).padStart(2, "0")}`}
							</span>
						</div>
						<span style={{ "font-size": "25px", "white-space": "normal" }}>{selected().title}</span>
						<span style={{ color: "#c3d0e3", "font-size": "15px", "white-space": "normal",
							"flex-shrink": 1, "overflow-y": "hidden" }}>{selected().description}</span>
						<div style={{ "flex-grow": 1 }} />
						<div style={{ gap: "5px" }}>
							<span style={{ color: "#8fa4c1", "font-size": "12px" }}>操作方式</span>
							<span style={{ color: "#e2ebf8", "font-size": "14px", "white-space": "normal" }}>{selected().controls}</span>
						</div>
						<button id="start-example" onClick={() => openScene(selected().scene)}
							onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
							style={{ ...row, "justify-content": "center", height: "42px", "flex-shrink": 0, "border-radius": "8px",
								"border-width": "0px", "background-color": hover() ? "#f1f6ff" : selected().color,
								"font-size": "16px", color: "#0b1725" }}>开始</button>
					</div>
				</div>
			</div>
		</div>;
	}
}
