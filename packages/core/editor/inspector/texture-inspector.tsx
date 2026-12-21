import { createSignal, Show } from "solid-js";
import type { TextureSettings } from "../assets/texture-settings";
import { registerAssetInspector } from "../../../editor_app/editor/inspector/asset-inspector";
import { projects } from "../../../editor_app/editor/project/store";
import { t } from "../../../editor_app/editor/i18n";
import { text } from "../../../editor_app/editor/text";
import { Dropdown } from "../../../editor_app/editor/ui/dropdown";
import { Checkbox, NumberInput, PropertyRow } from "../../../editor_app/editor/ui/property-fields";

const labels = {
	sRGB: { cn: "sRGB（颜色贴图）", en: "sRGB (Color Texture)" },
	mipmaps: { cn: "生成 Mipmap", en: "Generate Mipmaps" },
	filter: { cn: "Mipmap 过滤", en: "Mipmap Filtering" },
	border: { cn: "保留边缘", en: "Border Mipmaps" },
	preserveCoverage: { cn: "保持覆盖率", en: "Preserve Coverage" },
	alphaCutoff: { cn: "透明度阈值", en: "Alpha Cutoff" },
	fade: { cn: "淡出至灰色", en: "Fadeout to Gray" },
	fadeStart: { cn: "起始层级", en: "Fade Start" },
	fadeEnd: { cn: "结束层级", en: "Fade End" },
	revert: { cn: "还原", en: "Revert" },
};

registerAssetInspector("TextureImporter", props =>
	<Show when={!props.shared && props.entry.texture} keyed>{settings =>
		<TextureInspector settings={settings} apply={draft =>
			props.save(reference => projects.saveTextureSettings(reference, draft))} />
	}</Show>);

function TextureInspector(props: { settings: TextureSettings; apply: (settings: TextureSettings) => void }) {
	const [draft, setDraft] = createSignal(props.settings);
	const changed = () => JSON.stringify(draft()) !== JSON.stringify(props.settings);
	function toggle(key: "sRGB" | "mipmaps" | "border" | "preserveCoverage" | "fade") {
		return <PropertyRow label={t(labels[key])}>
			<Checkbox label={t(labels[key])} checked={draft()[key]}
				onChange={value => setDraft({ ...draft(), [key]: value })} />
		</PropertyRow>;
	}
	function number(key: "alphaCutoff" | "fadeStart" | "fadeEnd") {
		return <PropertyRow label={t(labels[key])}>
			<NumberInput label={t(labels[key])} read={() => draft()[key]} step={key === "alphaCutoff" ? 0.01 : 1}
				range={key === "alphaCutoff" ? [0, 1] : key === "fadeStart" ? [0, draft().fadeEnd - 1] : [draft().fadeStart + 1, 14]}
				write={value => {
					if (key !== "alphaCutoff" && !Number.isInteger(value)) return false;
					setDraft({ ...draft(), [key]: value });
					return true;
				}} />
		</PropertyRow>;
	}
	return <>
		{toggle("sRGB")}
		{toggle("mipmaps")}
		<Show when={draft().mipmaps}>
			<PropertyRow label={t(labels.filter)}>
				<Dropdown label={t(labels.filter)} value={draft().filter}
					options={[{ value: "box", label: "Box" }, { value: "kaiser", label: "Kaiser" }]}
					onChange={value => setDraft({ ...draft(), filter: value === "kaiser" ? "kaiser" : "box" })} />
			</PropertyRow>
			{toggle("preserveCoverage")}
			<Show when={draft().preserveCoverage}>{number("alphaCutoff")}</Show>
			{toggle("border")}
			{toggle("fade")}
			<Show when={draft().fade}>{number("fadeStart")}{number("fadeEnd")}</Show>
		</Show>
		<div class="editor-detail-row">
			<button disabled={!changed()} onClick={() => setDraft(props.settings)}>{t(labels.revert)}</button>
			<button disabled={!changed()} onClick={() => props.apply(draft())}>{t(text.apply)}</button>
		</div>
	</>;
}
