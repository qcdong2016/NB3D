import { createSignal } from "solid-js";
import { NB3DComponent, type GameScript, type ScriptContext } from "nb3d:script";
import { Back, row } from "../Common";

const metallic = 0, roughness = 1, normalStrength = 2;

function Checkbox(props: { id: string; label: string; checked: boolean; onChange: (checked: boolean) => void }) {
	const [hover, setHover] = createSignal(false);
	return <button id={props.id} role="checkbox" aria-label={props.label} aria-checked={props.checked ? "true" : "false"}
		onClick={() => props.onChange(!props.checked)}
		onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
		style={{
			...row, gap: "6px", "flex-shrink": 0, padding: "7px", "border-width": "0px",
			"border-radius": "5px", "background-color": hover() ? "#293750" : "#00000000",
		}}>
		<div aria-hidden="true" style={{
			width: "16px", height: "16px", "align-items": "center", "justify-content": "center",
			"border-width": "1px", "border-radius": "4px", "font-family": "icons", "font-size": "11px",
			"border-color": props.checked || hover() ? "#80e8d3" : "#91a4be",
			"background-color": props.checked ? "#80e8d3" : "#0b1424", color: "#0b1924",
		}}><span>{props.checked ? "\uF00C" : ""}</span></div>
		<span style={{ color: "#f2f6ff", "font-size": "14px" }}>{props.label}</span>
	</button>;
}

@NB3DComponent({ label: "材质展台" })
export class Atelier implements GameScript {
	private readonly originals = new Map<StandardMaterial, number[]>();
	private light?: Node;
	private elapsed = 0;
	private readonly moving = createSignal(true);

	onStart({ root }: ScriptContext) {
		for (let i = 0; i < root.childCount(); i++) {
			const node = root.child(i)!;
			if (node.name() === "游光") this.light = node;
			for (let j = 0; j < node.componentCount(); j++) {
				const renderer = node.component(j);
				if (!(renderer instanceof StaticMeshRenderer)) continue;
				const material = renderer.material(0);
				if (material instanceof StandardMaterial)
					this.originals.set(material, [metallic, roughness, normalStrength].map(k => material.getParameter(k)));
			}
		}
	}

	private override(slot: number, value?: number) {
		for (const [material, original] of this.originals)
			material.setParameter(slot, value ?? original[slot]);
	}

	onUpdate(dt: number) {
		if (!this.light || !this.moving[0]()) return;
		this.elapsed += dt * 0.62;
		this.light.position = new Vector3(-2.8 * Math.cos(this.elapsed), 3.6 + 0.65 * Math.sin(this.elapsed), -2.6);
	}

	onExit() {
		for (const slot of [metallic, roughness, normalStrength]) this.override(slot);
		this.originals.clear();
	}

	render({ openScene, renderSettings, camera }: ScriptContext) {
		const lens = camera.getNode()!;
		const overview = lens.local();
		const [detail, setDetail] = createSignal(false);
		const [ssr, setSSR] = createSignal(renderSettings.screenSpaceReflections);
		const [taa, setTAA] = createSignal(camera.temporalAntiAliasing);
		const [ao, setAO] = createSignal(renderSettings.ssao);
		const [normal, setNormal] = createSignal(true);
		const [metal, setMetal] = createSignal(true);
		const [matte, setMatte] = createSignal(false);
		const [moving, setMoving] = this.moving;
		return <div style={{ ...row, "overflow-x": "auto", padding: "10px", gap: "6px" }}>
			<Back openScene={openScene} />
			<div style={{ ...row, gap: "2px", "flex-shrink": 0, padding: "3px", "border-radius": "8px",
				"background-color": "#101b2ef2" }}>
				<Checkbox id="detail" label="特写" checked={detail()} onChange={checked => {
					setDetail(checked);
					if (checked) lens.lookAt(new Vector3(-2.45, 2.93, -4.76), new Vector3(-0.17, 1.38, 0.15));
					else lens.setLocal(overview);
				}} />
				<Checkbox id="ao" label="SSAO" checked={ao()} onChange={checked => renderSettings.ssao = setAO(checked)} />
				<Checkbox id="ssr" label="SSR" checked={ssr()} onChange={checked => renderSettings.screenSpaceReflections = setSSR(checked)} />
				<Checkbox id="taa" label="TAA" checked={taa()} onChange={checked => camera.temporalAntiAliasing = setTAA(checked)} />
				<Checkbox id="normal" label="法线贴图" checked={normal()}
					onChange={checked => this.override(normalStrength, setNormal(checked) ? undefined : 0)} />
				<Checkbox id="metal" label="金属度" checked={metal()}
					onChange={checked => this.override(metallic, setMetal(checked) ? undefined : 0)} />
				<Checkbox id="matte" label="全磨砂" checked={matte()}
					onChange={checked => this.override(roughness, setMatte(checked) ? 0.95 : undefined)} />
				<Checkbox id="light" label="移动光源" checked={moving()} onChange={setMoving} />
			</div>
		</div>;
	}
}
