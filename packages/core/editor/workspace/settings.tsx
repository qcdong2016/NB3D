import { locale, setLocale, t, type Locale } from "../i18n";
import { text } from "../text";
import { Drawer } from "../ui/drawer";
import { Dropdown } from "../ui/dropdown";
import { PropertyRow } from "../ui/property-fields";

const languages: readonly { value: Locale; label: string }[] = [
	{ value: "zh-CN", label: "简体中文" },
	{ value: "en", label: "English" },
];

export function EditorSettings(props: { open: boolean; close: () => void; restoreFocus: () => void }) {
	return <Drawer id="editor-settings" title={t(text.editorSettings)} side="left"
		open={props.open} onClose={props.close} onClosed={props.restoreFocus}>
		<PropertyRow label={t(text.language)}>
			<Dropdown label={t(text.language)} value={locale()} options={languages} onChange={setLocale} />
		</PropertyRow>
	</Drawer>;
}
