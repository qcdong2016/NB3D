import { t } from "../i18n";
import { draggedAssetReference } from "../assets/drag";
import { modelSubassetName } from "../assets/model-info";
import { type AssetReference } from "../assets/reference";
import { projects } from "../project/store";
import { For, type JSX } from "solid-js";
import { basename } from "../assets/files";
import { assets } from "../project/state";
import { reflectedLabel } from "./reflected-fields";
import { currentMesh, meshDrawable, type SceneReferences } from "../scene/scene-references";
import { AssetDropField } from "../ui/asset-drop-field";
import { PropertyRow } from "../ui/property-fields";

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
	const child = projects.modelSubasset(reference);
	return child ? modelSubassetName(child) : entry ? basename(entry.path) : t("missing") + " " + reference;
}

function MeshProperty(props: InspectorSectionProps) {
	const value = () => { props.resourceRevision; return props.resources.mesh(props.node, props.index); };
	const label = () => {
		const reference = value();
		return reference ? referenceLabel(reference) : undefined;
	};
	const set = (reference: AssetReference | null) => {
		props.resources.setMesh(props.node, props.index, reference);
		props.onResourceEdit();
	};
	return <PropertyRow label={reflectedLabel("MeshRenderer.mesh")}>
		<AssetDropField typeLabel={reflectedLabel("Mesh")} value={label()} title={value() ?? undefined}
			accepts={entry => {
				const item = entry.subasset;
				if (!item) return props.type !== "SkinMeshDrawable" && entry.imported?.kind === "mesh";
				if (item.kind !== "mesh") return false;
				if (props.type !== "SkinMeshDrawable") return true;
				const reference = value();
				if (!item.data.skinned || entry.imported?.kind !== "model" || !reference ||
					projects.assetEntry(reference)?.guid !== entry.guid) return false;
				const currentPart = projects.modelSubasset(reference);
				if (currentPart?.kind !== "mesh") return false;
				const nodes = Object.values(entry.imported.nodes);
				const current = nodes.find(node => node.part === currentPart.index)?.joints;
				const next = nodes.find(node => node.part === item.index)?.joints;
				return !!current && !!next && current.length === next.length && current.every((joint, i) => joint === next[i]);
			}}
			onDrop={entry => set(draggedAssetReference(entry))}
			onClear={() => set(null)} />
	</PropertyRow>;
}

function MeshSection(props: InspectorSectionProps) {
	const slots = () => {
		props.resourceRevision;
		const count = currentMesh(meshDrawable(props.node, props.index))?.subMeshCount() ?? 0;
		const saved = props.resources.materialSlots(props.node, props.index).length;
		return Array.from({ length: Math.max(count, saved) }, (_, slot) => slot);
	};
	return <>
		<MeshProperty {...props} />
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
					title={reference() ?? undefined} accepts={entry => entry.subasset ? entry.subasset.kind === "material" : Boolean(entry.material)}
					onDrop={entry => set(draggedAssetReference(entry))} onClear={() => set(null)} />
			</PropertyRow>;
		}}</For>
	</>;
}

registerInspectorSection("InstancedMeshDrawable", MeshSection);
registerInspectorSection("SkinMeshDrawable", MeshSection);
