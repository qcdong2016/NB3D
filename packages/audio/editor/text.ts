import type { Message } from "../../editor_app/editor/i18n";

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

export const propertyLabels = {
	"AudioSource.bus": { cn: "混音分组", en: "Audio bus" },
	"AudioSource.fadeSeconds": { cn: "音乐淡入淡出（秒）", en: "Music fade (s)" },
	"AudioSource.spatial": { cn: "空间音频", en: "Spatial audio" },
	"AudioSource.minDistance": { cn: "开始衰减距离", en: "Min distance" },
	"AudioSource.maxDistance": { cn: "静音距离", en: "Max distance" },
	"AudioListener.enabled": { cn: "启用监听", en: "Enabled" },
	"AudioListener.priority": { cn: "监听优先级", en: "Listener priority" },
	"AudioReverbZone.radius": { cn: "混响半径", en: "Reverb radius" },
	"AudioReverbZone.blendDistance": { cn: "边缘过渡距离", en: "Blend distance" },
	"AudioReverbZone.wet": { cn: "混响强度", en: "Wet level" },
} satisfies Record<string, Message>;
