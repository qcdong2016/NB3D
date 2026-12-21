import { createSignal, type JSX } from "solid-js";
import type { ScriptContext } from "nb3d:script";

export const screen: JSX.CSSProperties = {
	width: "100%", height: "100%", "overflow-y": "auto",
	"background-color": "#0a1020", color: "#f2f6ff", "align-items": "center",
};
export const row: JSX.CSSProperties = { "flex-direction": "row", "align-items": "center", gap: "10px" };

export function Action(props: { id: string; label: string; active?: boolean; click: () => void }) {
	const [hover, setHover] = createSignal(false);
	return <button id={props.id} onClick={props.click}
		onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
		style={{
			"border-radius": "8px", padding: "10px", "font-size": "14px",
			"background-color": props.active ? "#80e8d3" : hover() ? "#293750" : "#131e33",
			"border-color": props.active || hover() ? "#80e8d3" : "#344361",
			color: props.active ? "#0b1924" : "#f2f6ff",
		}}>{props.label}</button>;
}

export function Back(props: Pick<ScriptContext, "openScene">) {
	return <Action id="back-gallery" label="‹  返回示例集" click={() => props.openScene("res://Assets/Gallery.scene")} />;
}
