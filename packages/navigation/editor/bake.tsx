import { createMemo, createSignal, For, Show } from "solid-js";
import { errorMessage } from "../../editor_app/editor/assets/database";
import { registerNativeAsset } from "../../editor_app/editor/assets/native-assets";
import { isAssetReference, type AssetReference } from "../../editor_app/editor/assets/reference";
import { t } from "../../editor_app/editor/i18n";
import { updateProject } from "../../editor_app/editor/project/state";
import { projects } from "../../editor_app/editor/project/store";
import { registerSceneComponent } from "../../editor_app/editor/scene/component-extensions";
import { document, editor, hierarchy, inspected, markDirty, runtimeDocument, select, selection } from "../../editor_app/editor/scene/editor-scene";
import { onDrawGizmosSelected } from "../../editor_app/editor/scene/gizmos";
import { text as shared } from "../../editor_app/editor/text";
import { text } from "./text";
import { LayerMaskDropdown } from "../../editor_app/editor/inspector/layers";
import { registerInspectorSection } from "../../editor_app/editor/inspector/sections";
import { Dropdown } from "../../editor_app/editor/ui/dropdown";
import { FloatingWindow } from "../../editor_app/editor/ui/floating-window";
import { Checkbox, NumberInput, PropertyRow } from "../../editor_app/editor/ui/property-fields";

registerSceneComponent("NavMeshSurface", { single: true });
registerSceneComponent("NavMeshAgent", { single: true });

registerNativeAsset({
	generated: true, name: "NavMeshData", get title() { return t(text.navMeshData); }, suffix: ".navmesh", importer: "NavMeshDataImporter", resource: NavMeshData,
	inspect(props) {
		const data = () => props.entry.nativeAsset as NavMeshData | undefined;
		return <>
			<PropertyRow label={t(text.polygons)}><span>{data()?.getPolygonCount()}</span></PropertyRow>
			<PropertyRow label={t(text.tiles)}><span>{data()?.getTileCount()}</span></PropertyRow>
		</>;
	},
});

onDrawGizmosSelected("NavMeshSurface", (gizmos, component) => {
	gizmos.matrix = Matrix.identity();
	(component as NavMeshSurface).navMeshData?.draw(gizmos);
});
onDrawGizmosSelected("NavMeshAgent", (gizmos, component) => {
	gizmos.matrix = Matrix.identity();
	gizmos.color = new Color(1, 0.8, 0.1);
	(component as NavMeshAgent).drawPath(gizmos);
});

function createAsset(data: NavMeshData): AssetReference {
	const base = document().path?.replace(/\.(scene|prefab)$/i, "") || "Assets/NavMesh";
	let path = base + ".navmesh";
	for (let i = 1; projects.assetEntryAtPath(path); i++) path = base + "-" + i + ".navmesh";
	return projects.createNativeAsset(path, data);
}

const fields = [
	["agentRadius", 0.05, 5], ["agentHeight", 0.3, 10], ["agentClimb", 0, 2],
	["agentSlope", 0, 89], ["voxelSize", 0.05, 1], ["tileSize", 16, 512],
] as const;

function SurfaceSettings(props: { item: NavMeshSurface; location: "window" | "inspector" }) {
	const { item } = props;
	const node = item.getNode()!;
	const [status, setStatus] = createSignal("");
	const reference = () => {
		inspected()?.resources.track();
		const value = document().resources.asset(node, item.nodeIndex(), "navMeshData");
		return isAssetReference(value) ? value : undefined;
	};
	function bake() {
		const previous = item.navMeshData;
		const existing = reference();
		const entry = existing && projects.assetEntry(existing);
		try {
			if (existing && !entry) throw new Error(t(shared.missing) + " " + existing);
			if (entry && (!(entry.nativeAsset instanceof NavMeshData) || !entry.nativeHash))
				throw new Error(t(shared.missing) + " " + existing);
			const data = item.buildNavMesh();
			if (!data) throw new Error(t(text.failed));
			if (existing && entry?.nativeHash) {
				// Keep the shared instance in sync with disk if the hash check or write fails.
				try {
					projects.saveNativeAsset(existing, data, entry.nativeHash);
				} catch (error) {
					const project = projects.info();
					if (project) data.load(project.root + "/" + entry.path);
					throw error;
				}
			} else {
				const key = createAsset(data);
				document().resources.setAsset(node, item.nodeIndex(), "navMeshData", key);
				markDirty();
			}
			updateProject();
			editor.refreshReferences();
			setStatus(t(text.result, { tiles: data.getTileCount(), count: data.getPolygonCount() }));
		} catch (error) {
			item.navMeshData = previous;
			setStatus(errorMessage(error));
		}
	}
	function read<K extends typeof fields[number][0] | "tiled" | "collectObjects" | "useGeometry" | "layerMask">(field: K): NavMeshSurface[K] {
		inspected()?.trackProperty(item.nodeIndex(), field);
		return item[field];
	}
	function changed() {
		setStatus(t(text.changed));
		markDirty();
	}
	return <>
		<PropertyRow label={t(text.collectObjects)}>
			<Dropdown label={t(text.collectObjects)} value={String(read("collectObjects"))} options={[
				{ value: String(CollectObjects.All), label: t(text.allObjects) },
				{ value: String(CollectObjects.Children), label: t(text.children) },
			]} onChange={value => { item.collectObjects = Number(value); changed(); }} />
		</PropertyRow>
		<PropertyRow label={t(text.layerMask)}>
			<LayerMaskDropdown id={"nav-layers-" + props.location} label={t(text.layerMask)} value={read("layerMask")}
				onChange={value => { item.layerMask = value; changed(); }} />
		</PropertyRow>
		<PropertyRow label={t(text.useGeometry)}>
			<Dropdown label={t(text.useGeometry)} value={String(read("useGeometry"))} options={[
				{ value: String(NavMeshCollectGeometry.RenderMeshes), label: t(text.renderMeshes) },
				{ value: String(NavMeshCollectGeometry.PhysicsColliders), label: t(text.physicsColliders) },
			]} onChange={value => { item.useGeometry = Number(value); changed(); }} />
		</PropertyRow>
		<span class="editor-hint">{t(text.terrainHint)}</span>
		<PropertyRow label={t(text.tiled)}>
			<Checkbox label={t(text.tiled)} checked={read("tiled")} onChange={value => {
				item.tiled = value;
				changed();
			}} />
		</PropertyRow>
		<For each={fields}>{([field, min, max]) => <Show when={field !== "tileSize" || read("tiled")}>
			<PropertyRow label={t(text[field])}>
				<NumberInput label={t(text[field])} range={[min, max]} step={field === "tileSize" ? 1 : undefined}
					read={() => read(field)} write={value => {
						if (field === "tileSize" && !Number.isInteger(value)) return false;
						item[field] = value;
						changed();
						return true;
					}} />
			</PropertyRow>
		</Show>}</For>
		<Show when={read("tiled")}>
			<span>{t(text.tileHint, { size: Number((read("tileSize") * read("voxelSize")).toPrecision(6)) })}</span>
		</Show>
		<Show when={props.location === "window"}>
			<span>{reference() ? projects.assetPath(reference()!) : t(text.navMeshData) + " · —"}</span>
		</Show>
		<Show when={reference()}><span>{t(text.shared)}</span></Show>
		<div class="row scene-dialog-actions">
			<Show when={reference()}>
				<button disabled={!!runtimeDocument()} onClick={() => {
					document().resources.setAsset(node, item.nodeIndex(), "navMeshData", null);
					item.navMeshData = undefined;
					editor.resourceEdited();
					setStatus("");
				}}>{t(text.clear)}</button>
			</Show>
			<button class="primary-action" disabled={!!runtimeDocument() || !read("layerMask")} onClick={bake}>{t(reference() ? text.rebake : text.bake)}</button>
		</div>
		<span>{status()}</span>
	</>;
}

registerInspectorSection("NavMeshSurface", props =>
	<SurfaceSettings item={props.component as NavMeshSurface} location="inspector" />,
	["collectObjects", "layerMask", "useGeometry", "tiled", ...fields.map(([name]) => name)]);

export function BakeWindow(props: { close: () => void }) {
	const surface = createMemo(() => {
		inspected()?.components.track();
		const node = selection();
		if (!node || runtimeDocument()) return;
		for (let i = 0; i < node.componentCount(); ++i) {
			const component = node.component(i);
			if (component instanceof NavMeshSurface) return component;
		}
	});
	return <FloatingWindow id="navigation-bake" title={t(text.navigationBake)} x={110} y={100} close={props.close}>
		<Show keyed when={surface()} fallback={<>
			<span>{t(text.selectSurface)}</span>
			<button disabled={!!runtimeDocument()} onClick={() => {
				const root = hierarchy().items[0];
				editor.addComponent(root, NavMeshSurface);
				select(root.value);
			}}>{t(text.addSurface)}</button>
		</>}>
			{item => <SurfaceSettings item={item} location="window" />}
		</Show>
	</FloatingWindow>;
}
