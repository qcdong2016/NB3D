import { t } from "../i18n";
import { assetReference, type AssetReference } from "../assets/reference";
import { projects } from "../project/store";
import { createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import { basename } from "../assets/files";
import { assets } from "../project/state";
import { reflectedLabel } from "./reflected-fields";
import { currentMesh, meshDrawable, type SceneReferences } from "../scene/scene-references";
import { AssetDropField } from "../ui/asset-drop-field";
import { NumberInput, PropertyRow } from "../ui/property-fields";

export interface InspectorSectionProps {
	node: Node;
	component: Component;
	type: string;
	index: number;
	resources: SceneReferences;
	resourceRevision: number;
	onResourceEdit: () => void;
	onEdit: () => void;
}

type InspectorSection = (props: InspectorSectionProps) => JSX.Element;
const sections = new Map<string, InspectorSection[]>();
type NumberValidator = (value: number, read: (name: string) => unknown) => boolean;
const numberValidators: Readonly<Record<string, NumberValidator>> = {
	"Camera.fov": value => value > 0 && value < Math.PI,
	"Camera.nearClip": (value, read) => value > 0 && value < Number(read("farClip")),
	"Camera.farClip": (value, read) => value > Number(read("nearClip")),
};

export function validateInspectorProperty(type: string, name: string, value: number, read: (name: string) => unknown) {
	return numberValidators[type + "." + name]?.(value, read) ?? true;
}

export function registerInspectorSection(type: string, section: InspectorSection) {
	const registered = sections.get(type) ?? [];
	registered.push(section);
	sections.set(type, registered);
}

export function inspectorSections(type: string): readonly InspectorSection[] {
	return sections.get(type) ?? [];
}

export function referenceLabel(reference: AssetReference) {
	assets();
	const entry = projects.assetEntry(reference);
	return entry ? basename(entry.path) : t("missing") + " " + reference;
}

function MeshProperty(props: { reference: () => AssetReference | null | undefined; skinned: boolean; set: (reference: AssetReference | null) => void }) {
	const value = () => props.reference();
	return <PropertyRow label={reflectedLabel("MeshRenderer.mesh")}>
		<AssetDropField typeLabel={reflectedLabel("Mesh")} value={value() ? referenceLabel(value()!) : undefined}
			title={value() ?? undefined} accepts={entry => !props.skinned && entry.imported?.kind === "mesh"}
			onDrop={entry => { props.set(assetReference(entry)); }}
			onClear={() => props.set(null)} />
	</PropertyRow>;
}

function AudioSection(props: InspectorSectionProps) {
	const source = props.component as AudioSource;
	const reference = () => { props.resourceRevision; return props.resources.audioClip(props.node, props.index); };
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
		props.resources.setAudioClip(props.node, props.index, reference);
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

function MeshSection(props: InspectorSectionProps) {
	const slots = () => {
		props.resourceRevision;
		const count = currentMesh(meshDrawable(props.node, props.index))?.subMeshCount() ?? 0;
		const saved = props.resources.materialSlots(props.node, props.index).length;
		return Array.from({ length: Math.max(count, saved) }, (_, slot) => slot);
	};
	return <>
		<MeshProperty skinned={props.type === "SkinMeshDrawable"}
			reference={() => { props.resourceRevision; return props.resources.mesh(props.node, props.index); }}
			set={reference => { props.resources.setMesh(props.node, props.index, reference); props.onResourceEdit(); }} />
		<For each={slots()}>{slot => {
			const reference = () => {
				props.resourceRevision;
				const saved = props.resources.materialSlots(props.node, props.index);
				return saved[slot];
			};
			const set = (guid: AssetReference | null) => {
				props.resources.setMaterial(props.node, props.index, slot, guid);
				props.onResourceEdit();
			};
			return <PropertyRow label={reflectedLabel("MeshRenderer.materials") + " " + (slot + 1)}>
				<AssetDropField typeLabel={reflectedLabel("Material")} value={reference() ? referenceLabel(reference()!) : undefined}
					title={reference() ?? undefined} accepts={entry => Boolean(entry.material)}
					onDrop={entry => { set(assetReference(entry)); }} onClear={() => set(null)} />
			</PropertyRow>;
		}}</For>
	</>;
}

registerInspectorSection("AudioSource", AudioSection);
registerInspectorSection("InstancedMeshDrawable", MeshSection);
registerInspectorSection("SkinMeshDrawable", MeshSection);
