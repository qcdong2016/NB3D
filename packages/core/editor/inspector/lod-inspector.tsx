import { batch, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import type { AssetReference } from "../../../editor_app/editor/assets/reference";
import { t } from "../../../editor_app/editor/i18n";
import { MenuList, MenuOverlay } from "../../../editor_app/editor/menu";
import type { Element, PointerEvent } from "../../../editor_app/editor/runtime/nb3d-ui";
import { editor } from "../../../editor_app/editor/scene/editor-scene";
import { text } from "../../../editor_app/editor/text";
import { cancelPointerDrag, startPointerDrag } from "../../../editor_app/editor/ui/drag";
import { Dropdown } from "../../../editor_app/editor/ui/dropdown";
import { Checkbox, NumberInput, PropertyRow } from "../../../editor_app/editor/ui/property-fields";
import { PropertyEditor } from "../../../editor_app/editor/inspector/property-editors";
import { registerInspectorSection, type InspectorSectionProps } from "../../../editor_app/editor/inspector/sections";

const colors = ["#28689b", "#237768", "#95642d", "#775394", "#98515f", "#467497", "#587731", "#93552e"];
const labels = {
	fade: { cn: "过渡模式", en: "Fade mode" },
	none: { cn: "直接切换", en: "None" },
	cross: { cn: "交叉淡化", en: "Cross fade" },
	animate: { cn: "按时间淡化", en: "Animate fade" },
	width: { cn: "过渡宽度 %", en: "Fade width %" },
	height: { cn: "高度下限 %", en: "Min height %" },
	cull: { cn: "剔除", en: "Culled" },
	preview: { cn: "拖动预览", en: "Drag to preview" },
	reset: { cn: "退出预览", en: "End preview" },
	insert: { cn: "在前面插入", en: "Insert before" },
	remove: { cn: "删除档位", en: "Delete level" },
	bounds: { cn: "重算包围盒", en: "Recalculate bounds" },
	level: { cn: "细节级别", en: "Detail level" },
};

// Expand the far end so sub-percent culling thresholds remain reachable.
const position = (height: number) => 1 - Math.sqrt(height);
const percent = (fraction: number) => Number((fraction * 100).toFixed(4)) + "%";
type Slot = AssetReference | null;

registerInspectorSection("LODGroup", LodInspector, [
	"mesh", "lowerMeshes", "screenHeights", "fadeWidths", "fadeMode", "animateCrossFade",
]);

function LodInspector(props: InspectorSectionProps) {
	const group = props.component as LODGroup;
	const heights = createMemo(() => props.read("screenHeights") as number[]);
	const widths = createMemo(() => {
		const values = props.read("fadeWidths") as number[];
		return heights().map((_, i) => values[i] ?? 0.2);
	});
	const levels = createMemo(() => heights().map((_, i) => i));
	const [selection, select] = createSignal(0);
	const selected = createMemo(() => Math.min(selection(), heights().length - 1));
	const [preview, setPreview] = createSignal<number>();
	const [menu, setMenu] = createSignal<{ x: number; y: number }>();
	const crossFade = () => props.read("fadeMode") === LODFadeMode.CrossFade;
	const manual = () => crossFade() && !props.read("animateCrossFade");
	const upper = (i: number) => heights()[i - 1] ?? 1;
	const start = (i: number) => position(upper(i));
	const span = (i: number) => position(heights()[i]) - start(i);
	const cullStart = () => start(heights().length);
	const fadeStyle = (i: number) => {
		const lower = heights()[i];
		const edge = position(lower + (upper(i) - lower) * widths()[i]);
		const width = (position(lower) - edge) / span(i);
		return { left: percent(1 - width), width: percent(width) };
	};
	const meshes = () => {
		const lower = props.read("lowerMeshes") as Slot[];
		const first = props.read("mesh") as Slot | undefined;
		return levels().map(i => (i ? lower[i - 1] : first) ?? null);
	};
	const canInsert = () => heights().length < colors.length && upper(selected()) - heights()[selected()] >= 0.0002;
	function restructure(insert: boolean) {
		const index = selected();
		const values = heights().slice(), fades = widths().slice(), slots = meshes();
		if (insert) {
			if (!canInsert()) return;
			values.splice(index, 0, (upper(index) + values[index]) / 2);
			fades.splice(index, 0, 0.2);
			slots.splice(index, 0, slots[index]);
		} else {
			if (values.length === 1) return;
			values.splice(index, 1);
			fades.splice(index, 1);
			slots.splice(index, 1);
		}
		batch(() => {
			select(Math.min(index, values.length - 1));
			group.screenHeights = values;
			group.fadeWidths = fades;
			props.resources.setAsset(props.node, props.index, "mesh", slots[0]);
			props.resources.setAsset(props.node, props.index, "lowerMeshes", slots.slice(1));
			props.onResourceEdit();
		});
	}

	let bar!: Element;
	function showHeight(value?: number) {
		setPreview(value);
		group.previewHeight(editor.sceneCamera, value ?? -1);
	}
	onCleanup(() => {
		cancelPointerDrag(bar);
		if (preview() !== undefined) showHeight();
	});
	function drag(event: PointerEvent, index?: number) {
		const box = bar.getBoundingClientRect();
		if (!box.width) return;
		const sample = (pointer: PointerEvent) => {
			const x = Math.max(0, Math.min(1, (pointer.clientX - box.left) / box.width));
			const height = Math.round((1 - x) ** 2 * 10000) / 10000;
			if (index === undefined) return showHeight(height);
			const values = group.screenHeights;
			const min = index + 1 < values.length ? values[index + 1] + 0.0001 : 0;
			const max = (values[index - 1] ?? 1) - 0.0001;
			if (min > max) return;
			values[index] = Math.max(min, Math.min(max, height));
			props.write("screenHeights", values);
		};
		if (index !== undefined) select(index);
		startPointerDrag(event, bar, { threshold: 0, start: index === undefined ? sample : undefined, move: sample });
	}
	const previewLabel = () => {
		const value = preview();
		if (value === undefined) return t(labels.preview);
		const i = heights().findIndex(height => value >= height);
		return percent(value) + "  ·  " + (i < 0 ? t(labels.cull) : "LOD " + i);
	};
	return <>
		<PropertyRow label={t(labels.fade)}>
			<Dropdown label={t(labels.fade)} value={crossFade() ? "cross" : "none"}
				options={[{ value: "none", label: t(labels.none) }, { value: "cross", label: t(labels.cross) }]}
				onChange={value => props.write("fadeMode", value === "cross" ? LODFadeMode.CrossFade : LODFadeMode.None)} />
		</PropertyRow>
		<Show when={crossFade()}>
			<PropertyRow label={t(labels.animate)}>
				<Checkbox label={t(labels.animate)} checked={!!props.read("animateCrossFade")}
					onChange={value => props.write("animateCrossFade", value)} />
			</PropertyRow>
		</Show>
		<div class="lod-toolbar">
			<span class="lod-readout">{previewLabel()}</span>
			<Show when={preview() !== undefined}><button onClick={() => showHeight()}>{t(labels.reset)}</button></Show>
		</div>
		<div class="lod-bar" ref={(node: Element) => { bar = node; }}>
			<div class="lod-scrub" aria-label={t(labels.preview)} onPointerDown={(event: PointerEvent) => drag(event)}>
				<span>100%</span><span>0%</span>
				<span class="lod-camera" style={{ left: percent(Math.max(0.15, Math.min(0.85, position(preview() ?? 0.25)))) }}>
					{"\uF030"}
				</span>
			</div>
			<For each={levels()}>{i =>
				<button class={selected() === i ? "lod-band lod-selected" : "lod-band"}
					aria-label={"LOD " + i + " " + percent(heights()[i])}
					style={{ left: percent(start(i)), width: percent(span(i)), "background-color": colors[i] }}
					onClick={() => select(i)} onPointerDown={(event: PointerEvent) => {
						if (event.button !== 2) return;
						select(i);
						setMenu({ x: event.clientX, y: event.clientY });
					}}>
					<Show when={manual()}>
						<div class="lod-fade" style={fadeStyle(i)} />
					</Show>
					<span>{span(i) > 0.17 ? "LOD " + i : i}</span>
					<Show when={span(i) > 0.14}><span>{percent(heights()[i])}</span></Show>
				</button>
			}</For>
			<div class="lod-cull" style={{ left: percent(cullStart()), width: percent(1 - cullStart()) }}>
				{cullStart() < 0.86 ? t(labels.cull) : ""}
			</div>
			<For each={levels()}>{i =>
				<div class="lod-handle" style={{ left: percent(position(heights()[i])) }}
					aria-label={"LOD " + i + " " + t(labels.height)}
					onPointerDown={(event: PointerEvent) => drag(event, i)}><div /></div>
			}</For>
			<Show when={preview() !== undefined}>
				<div class="lod-marker" style={{ left: percent(position(preview()!)) }} />
			</Show>
		</div>
		<div class="lod-toolbar">
			<Dropdown label={t(labels.level)} value={String(selected())} onChange={value => select(Number(value))}
				options={levels().map(i => ({ value: String(i), label: "LOD " + i + "   " + percent(heights()[i]) }))} />
			<button disabled={!canInsert()} onClick={() => restructure(true)}>{t(labels.insert)}</button>
			<button disabled={levels().length === 1} onClick={() => restructure(false)}>{t(labels.remove)}</button>
		</div>
		<Show when={menu()} keyed>{point => {
			const frame = globalThis.__nb3dUI.document.getElementById("editor-overlays")?.getBoundingClientRect() ??
				globalThis.__nb3dUI.document.body.getBoundingClientRect();
			const close = () => setMenu(undefined);
			return <MenuOverlay dismiss={close} initialFocus="lod-insert">
				<MenuList id="lod-menu" ariaLabel={t(labels.level)} class="editor-node-menu"
					left={Math.max(0, Math.min(point.x - frame.left, frame.width - 256))}
					top={Math.max(0, Math.min(point.y - frame.top, frame.height - 80))} select={close}
					items={[
						{ id: "lod-insert", label: t(labels.insert), disabled: !canInsert(), run: () => restructure(true) },
						{ id: "lod-remove", label: t(labels.remove), disabled: levels().length === 1, run: () => restructure(false) },
					]} />
			</MenuOverlay>;
		}}</Show>
		<Show when={{ index: selected() }} keyed>{({ index }) => <>
			<PropertyRow label={t(labels.height)}>
				<NumberInput label={t(labels.height)} range={[0, 100]} step={0.1}
					read={() => (props.read("screenHeights") as number[])[index] * 100} write={value => {
						const next = heights().slice();
						if (value / 100 >= upper(index) || value / 100 <= (next[index + 1] ?? -1)) return false;
						next[index] = value / 100;
						return props.write("screenHeights", next);
					}} />
			</PropertyRow>
			<Show when={manual()}>
				<PropertyRow label={t(labels.width)}>
					<NumberInput label={t(labels.width)} range={[0, 100]} step={1}
						read={() => (props.read("fadeWidths") as number[])[index] * 100} write={value => {
							const next = widths().slice();
							next[index] = value / 100;
							return props.write("fadeWidths", next);
						}} />
				</PropertyRow>
			</Show>
			<PropertyRow label={t(text.mesh)}>
				<PropertyEditor label={t(text.mesh)} resource="Mesh" type="Mesh*" read={() => meshes()[index]}
					write={value => {
						if (!index) return props.write("mesh", value);
						const lower = meshes().slice(1);
						lower[index - 1] = value as Slot;
						return props.write("lowerMeshes", lower);
					}} />
			</PropertyRow>
		</>}</Show>
		<button onClick={() => group.recalculateBounds()}>{t(labels.bounds)}</button>
	</>;
}
