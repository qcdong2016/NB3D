import { t } from "../../editor_app/editor/i18n";
import { text } from "./text";
import type { AssetEntry } from "../../editor_app/editor/assets/database";
import { defaultPreview } from "../../editor_app/editor/assets/previews";
import { PreviewLayout } from "../../editor_app/editor/assets/preview-layout";
import { AudioPreviewPlayer } from "./audio-preview";

export function audioPreview(entry: AssetEntry) {
	const info = entry.imported;
	if (info?.kind !== "audio") return defaultPreview(entry);
	return <PreviewLayout entry={entry} type={t(text.audioResource)}>
		{entry.artifact ? <AudioPreviewPlayer path={entry.artifact} duration={info.duration} />
			: <span>{info.duration.toFixed(2)} {t(text.secondsUnit)}</span>}
	</PreviewLayout>;
}
