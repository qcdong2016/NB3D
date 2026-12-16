import { createSignal, For, type JSX } from "solid-js";
import { VibeComponent, type GameScript, type ScriptContext } from "vibe:script";
import { row, screen } from "./Common";

function Orbits() {
	return <div style={{ position: "relative", width: "148px", height: "148px" }}>
		<For each={[144, 108, 70]}>{size =>
			<div style={{
				position: "absolute", left: (148 - size) / 2 + "px", top: (148 - size) / 2 + "px",
				width: size + "px", height: size + "px", "border-radius": "80px",
				"border-width": "1px", "border-color": "#46658b",
			}} />
		}</For>
		<For each={[[74, 74, 42, "#87dfff"], [17, 30, 16, "#ff649c"], [125, 91, 20, "#ffbd72"], [48, 98, 10, "#6bf5d5"]] as const}>
			{([x, y, size, color]) => <div style={{
				position: "absolute", left: x - size / 2 + "px", top: y - size / 2 + "px",
				width: size + "px", height: size + "px", "border-radius": "24px", "background-color": color,
				"box-shadow": "0px 0px 20px " + color + "80",
			}} />}
		</For>
	</div>;
}

function Grid() {
	return <div style={{ gap: "7px" }}>
		<For each={["010", "111", "010"]}>{line =>
			<div style={{ ...row, gap: "7px" }}>
				<For each={[...line]}>{lit => <div style={{
					width: "35px", height: "35px", "border-radius": "8px",
					"background-color": lit === "1" ? "#80e8d3" : "#264151",
				}} />}</For>
			</div>
		}</For>
	</div>;
}

function Example(props: {
	id: string; number: string; title: string; description: string; accent: string;
	children: JSX.Element; enter: () => void;
}) {
	const [hover, setHover] = createSignal(false);
	return <button id={props.id} onClick={props.enter}
		onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
		style={{
			width: "48%", "flex-direction": "column", "align-items": "stretch",
			padding: "20px", gap: "10px", "border-radius": "16px",
			"background-color": hover() ? "#1a2944" : "#131e33",
			"border-color": hover() ? props.accent : "#2a3c58",
		}}>
		<span style={{ color: props.accent, "font-size": "12px" }}>{props.number}</span>
		<div style={{ height: "166px", "align-items": "center", "justify-content": "center" }}>{props.children}</div>
		<span style={{ "font-size": "24px", color: "#f2f6ff" }}>{props.title}</span>
		<span style={{ color: "#a7bbd6", "font-size": "14px" }}>{props.description}</span>
		<span style={{ color: props.accent, "font-size": "15px" }}>进入示例  ›</span>
	</button>;
}

@VibeComponent({ id: "gallery", label: "示例选择" })
export class Gallery implements GameScript {
	render({ openScene }: ScriptContext) {
		return <div id="gallery" style={screen}>
			<div style={{ "flex-grow": 1 }} />
			<div style={{ width: "96%", "max-width": "800px", padding: "20px", gap: "14px" }}>
				<span style={{ "font-size": "14px", color: "#80e8d3" }}>VIBE   /   EXAMPLES</span>
				<span style={{ "font-size": "34px" }}>示例集</span>
				<div style={{ ...row, "align-items": "stretch", "justify-content": "space-between" }}>
					<Example id="enter-lights" number="01    /    3D" title="光轨" accent="#89d9ff"
						description="调节六盏灯的运动节奏" enter={() => openScene("res://Assets/MovingLights/LightStage.scene")}>
						<Orbits />
					</Example>
					<Example id="enter-grid" number="02    /    SOLIDJS" title="星阵" accent="#80e8d3"
						description="翻转方格，点亮整片星阵" enter={() => openScene("res://Assets/StarGrid/StarGrid.scene")}>
						<Grid />
					</Example>
				</div>
			</div>
			<div style={{ "flex-grow": 1 }} />
		</div>;
	}
}
