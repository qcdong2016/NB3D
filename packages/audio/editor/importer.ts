import { t } from "../../editor_app/editor/i18n";
import { text } from "./text";
import { isRecord } from "../../editor_app/editor/assets/files";
import type { AssetImporter } from "../../editor_app/editor/assets/importers";

export const audioImporter: AssetImporter = {
	name: "AudioImporter",
	version: 1,
	extension: "vaudio",
	resource({ artifact }) {
		return artifact ? { type: AudioClip, load: () => ({ value: ResourceCache.load(AudioClip, artifact) }) } : undefined;
	},
	run(source, output) {
		const duration = AudioClip.probeDuration(source);
		if (duration < 0) throw new Error(t(text.couldNotDecodeAudio));
		if (!Filesystem.copyFile(source, output)) throw new Error(t(text.couldNotWriteTheAudioImportCache));
		return { kind: "audio", duration };
	},
	readInfo(value) {
		if (isRecord(value) && value.kind === "audio" && typeof value.duration === "number" &&
			Number.isFinite(value.duration) && value.duration >= 0)
			return { kind: "audio", duration: value.duration };
	},
};
