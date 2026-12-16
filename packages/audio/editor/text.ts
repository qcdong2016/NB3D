import type { Message } from "../../core/editor/i18n";

export const text = {
	audioOutputFailed: {
		cn: "无法播放音频，请检查输出设备",
		en: "Could not play audio. Check the output device.",
	},
	audioPlaybackPosition: {
		cn: "音频播放进度",
		en: "Audio playback position",
	},
	audioResource: {
		cn: "音频",
		en: "Audio",
	},
	couldNotDecodeAudio: {
		cn: "无法解码音频",
		en: "Could not decode audio",
	},
	couldNotLoadAudio: {
		cn: "无法加载音频",
		en: "Could not load audio",
	},
	couldNotPauseAudio: {
		cn: "无法暂停音频",
		en: "Could not pause audio",
	},
	couldNotSeekToThatPosition: {
		cn: "无法跳转到指定位置",
		en: "Could not seek to that position",
	},
	couldNotWriteTheAudioImportCache: {
		cn: "无法写入音频导入缓存",
		en: "Could not write the audio import cache",
	},
	invalidAudioReference: {
		cn: "音频引用无效",
		en: "Invalid audio reference",
	},
	pauseAudio: {
		cn: "暂停音频",
		en: "Pause audio",
	},
	playAudio: {
		cn: "播放音频",
		en: "Play audio",
	},
	secondsUnit: {
		cn: "秒",
		en: "s",
	},
} satisfies Record<string, Message>;
