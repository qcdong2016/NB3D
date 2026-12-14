import { createSignal, onCleanup, Show } from "solid-js";
import { t } from "../../core/editor/i18n";
import { assetReference, type AssetReference } from "../../core/editor/assets/reference";
import { reflectedLabel } from "../../core/editor/inspector/reflected-fields";
import { referenceLabel, registerInspectorSection, type InspectorSectionProps } from "../../core/editor/inspector/sections";
import { AssetDropField } from "../../core/editor/ui/asset-drop-field";
import { NumberInput, PropertyRow } from "../../core/editor/ui/property-fields";

function AudioSection(props: InspectorSectionProps) {
	const source = props.component as AudioSource;
	const reference = () => { props.resourceRevision; return props.resources.componentAsset(props.node, "audioClip", props.index); };
	const [error, setError] = createSignal("");
	const [previewing, setPreviewing] = createSignal(false);
	const stop = () => {
		if (previewing()) source.stop();
		setPreviewing(false);
		setError("");
	};
	onCleanup(stop);
	const setReference = (reference: AssetReference | null) => {
		stop();
		props.resources.setComponentAsset(props.node, "audioClip", props.index, reference);
		props.onResourceEdit();
	};
	return <>
		<PropertyRow label={reflectedLabel("AudioSource.clip")}>
			<AssetDropField typeLabel={reflectedLabel("AudioClip")}
				value={reference() ? referenceLabel(reference()!) : undefined}
				title={reference() ?? undefined} accepts={entry => entry.imported?.kind === "audio"}
				onDrop={entry => { setReference(assetReference(entry)); }}
				onClear={() => setReference(null)} />
		</PropertyRow>
		<PropertyRow label={reflectedLabel("AudioMixer.masterVolume")}>
			<NumberInput label={reflectedLabel("AudioMixer.masterVolume")} read={() => AudioMixer.masterVolume()} write={value => {
				if (value < 0 || value > 1) return false;
				AudioMixer.setMasterVolume(value);
				return true;
			}} />
		</PropertyRow>
		<div class="row">
			<button disabled={!reference()} onClick={() => {
				const played = source.play();
				setPreviewing(played);
				setError(played ? "" : t("couldNotPlayAudioCheckTheAudioAssetAndOutputDevice"));
			}}>{t("previewAudio")}</button>
			<button disabled={!previewing()} onClick={stop}>{t("stop")}</button>
		</div>
		<Show when={error()}><span class="editor-error" role="alert">{error()}</span></Show>
	</>;
}

registerInspectorSection("AudioSource", AudioSection);
