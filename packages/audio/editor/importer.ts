import { t } from "../../core/editor/i18n";
import { isRecord } from "../../core/editor/assets/files";
import type { AssetImporter } from "../../core/editor/assets/importers";
import { audioPreview } from "../../core/editor/assets/previews";

export const audioImporter: AssetImporter = {
	name: "AudioImporter",
	version: 1,
	extension: "vaudio",
	preview: audioPreview,
	run(source, output) {
		const duration = AudioClip.probeDuration(source);
		if (duration < 0) throw new Error(t("couldNotDecodeAudio"));
		if (!Filesystem.copyFile(source, output)) throw new Error(t("couldNotWriteTheAudioImportCache"));
		return { kind: "audio", duration };
	},
	readInfo(value) {
		if (isRecord(value) && value.kind === "audio" && typeof value.duration === "number" &&
			Number.isFinite(value.duration) && value.duration >= 0)
			return { kind: "audio", duration: value.duration };
	},
};
