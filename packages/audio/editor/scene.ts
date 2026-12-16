import { isAssetReference } from "../../core/editor/assets/reference";
import { t } from "../../core/editor/i18n";
import { text } from "./text";
import { registerSceneComponent } from "../../core/editor/scene/component-extensions";
import { expect } from "../../core/editor/scene/document-values";

registerSceneComponent("AudioSource", {
	constructor: AudioSource,
	save(node, index, _component, { resources }) {
		return { clip: resources.componentAsset(node, "audioClip", index) };
	},
	restore({ resources }) {
		return (node, index, _component, state) => {
			const clip = state?.clip ?? null;
			expect(clip === null || isAssetReference(clip), t(text.invalidAudioReference));
			resources.setComponentAsset(node, "audioClip", index, clip);
		};
	},
	apply({ assets, resources, issues }) {
		const clips = new Map<string, AudioClip | undefined>();
		return (node, index) => {
			const source = node.component(index) as AudioSource;
			const reference = resources.componentAsset(node, "audioClip", index);
			const artifact = reference && assets.audioArtifact(reference);
			if ((artifact || "") !== source.clipPath()) {
				if (artifact && !clips.has(artifact)) clips.set(artifact, AudioClip.load(artifact, false));
				source.clip = artifact ? clips.get(artifact) : undefined;
			}
			if (reference && !source.clipPath()) issues.push({ node, message: t(text.couldNotLoadAudio) + " " + reference });
		};
	},
});
