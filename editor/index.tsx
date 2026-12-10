import { batch, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { AssetDetails } from "./asset-details";
import { FileTree, OpenSceneDialog, SaveDocumentDialog } from "./file-tree";
import { Inspector } from "./inspector";
import { registerInspectorSection } from "./inspector-sections";
import { AssetInspector } from "./asset-inspector";
import { applyTerrainBrush, loadDefaultTerrain, resetTerrainTools, TerrainInspector, terrainBrush, terrainBrushHint } from "./terrain";
import { drawSelectedGizmos } from "./gizmos";
import { TransformGizmo, ViewportCamera, type TransformDrag, type TransformTool } from "./transform-gizmo";
import type { Element, PointerEvent } from "./vibe-ui";
import { mountEditorDock } from "./layout";
import { FloatingWindow } from "./ui/floating-window";
import { dismissActiveOverlay, MenuBar, MenuOverlay, type MenuGroup } from "./menu";
import { TreeView, type TreeDropPlacement, type TreeItem } from "./ui/tree-view";
import { assets, project, selectAsset, selectedAssetEntry, updateProject, ProjectDialog } from "./project";
import { projects } from "./project-store";
import { errorMessage } from "./assets/database";
import { basename } from "./assets/files";
import { materialSuffix } from "./assets/materials";
import { SceneReferences, type ResourceIssue } from "./scene-references";
import { componentTypes, documentSuffix, isDocumentPath, type DocumentKind } from "./scene-document";
export { default as editorStyles } from "./editor.uss?raw";

const viewportId = "editor-viewport";
type Document = {
	root: Node;
	path?: string;
	hash?: string;
	kind: DocumentKind;
	resources: SceneReferences;
	issues?: readonly ResourceIssue[];
};

function createDocument(kind: DocumentKind): Document {
	const root = new Node();
	root.setName(kind === "scene" ? "新场景" : "新 Prefab");
	return { kind, root, resources: new SceneReferences() };
}

const [document, setDocument] = createSignal(createDocument("prefab"));
const [dirty, setDirty] = createSignal(false);
const [documentError, setDocumentError] = createSignal("");
const [resourceIssues, setResourceIssues] = createSignal<readonly ResourceIssue[]>([]);
const [resourceRevision, setResourceRevision] = createSignal(0);
const [assetCreation, setAssetCreation] = createSignal<{ kind: "prefab" | "material"; folder: string }>();
const [assetCreationError, setAssetCreationError] = createSignal("");
const [picker, setPicker] = createSignal<"scene" | "prefab" | "instantiate">();
const [projectDialog, setProjectDialog] = createSignal<{ kind: "import" | "folder"; folder?: string }>();
const [confirmChange, setConfirmChange] = createSignal<{ run: () => void }>();
const [saveRequest, setSaveRequest] = createSignal<{ kind: DocumentKind; afterSave?: () => void }>();
const [exitRequested, setExitRequested] = createSignal(false);
let leaveEditor = () => {};
const markDirty = () => setDirty(true);

function beforeLeaving(run: () => void) {
	cancelTransformDrag?.();
	if (dirty()) setConfirmChange({ run });
	else run();
}
const [selection, select] = createSignal<TreeItem<Node>>();
const [sceneError, setSceneError] = createSignal("");
const [hierarchyRevision, setHierarchyRevision] = createSignal(0);
const [transformRevision, setTransformRevision] = createSignal(0);
const [transformTool, setTransformTool] = createSignal<TransformTool>("move");
let highlightedHandle: string | undefined;
let cancelTransformDrag: (() => void) | undefined;

function refreshTransform() {
	setTransformRevision(value => value + 1);
	setBrushPreview(undefined);
}

export function handleEditorEscape() {
	if (!cancelTransformDrag) return dismissActiveOverlay();
	cancelTransformDrag();
	return true;
}
const [brushPreview, setBrushPreview] = createSignal<{ terrain: Terrain; point: Vector3 }>();
const selectedTerrain = createMemo(() => {
	const node = selection()?.value;
	if (!node) return;
	for (let i = 0; i < node.componentCount(); i++) {
		if (node.componentType(i) === "Terrain") return node.component(i) as Terrain | undefined;
	}
});

type SceneTreeItem = TreeItem<Node> & { parent?: Node; index: number };

function refreshHierarchy() {
	markDirty();
	setHierarchyRevision(value => value + 1);
}

function findCamera(node: Node): { node: Node; camera: Camera } | undefined {
	for (let i = 0; i < node.componentCount(); i++) {
		if (node.componentType(i) !== "Camera") continue;
		const camera = node.component(i) as Camera | undefined;
		if (camera) return { node, camera };
	}
	for (let i = 0; i < node.childCount(); i++) {
		const child = node.child(i);
		const found = child && findCamera(child);
		if (found) return found;
	}
}

class EditorScene {
	private cameraNode?: Node;
	private lens?: Camera;
	private gizmos?: Gizmos;
	private grid?: DebugRenderer;
	private center = new Vector3();
	private yaw = 0;
	private pitch = 0;
	private distance = 0;

	start() {
		const scene = app.sceneRoot();
		if (!scene) return;
		scene.setName("场景");
		const debugRenderer = (name: string) => {
			const node = new Node();
			node.setName(name);
			node.setEditorVisible(false);
			scene.addChild(node);
			return node.createComponent(DebugRenderer);
		};
		this.grid = debugRenderer("网格");
		const handles = debugRenderer("Gizmos");
		this.gizmos = handles && Gizmos.create(handles);
		const camera = this.cameraNode = new Node();
		camera.setName("编辑器相机");
		const lens = this.lens = new Camera();
		lens.farClip = 1000;
		camera.addComponent(lens);
		scene.addChild(camera);
		app.setSceneCamera(lens);
		app.setSceneViewport(viewportId);
		this.showDocument(document());
	}

	prepare(width: number, height: number) {
		this.grid?.addGrid(60, 1, new Color(62 / 255, 62 / 255, 72 / 255));
		this.gizmos?.clear();
		const node = selection()?.value;
		const preview = brushPreview();
		const brushPoint = terrainBrush.mode() !== "view" && preview?.terrain === selectedTerrain() ? preview?.point : undefined;
		if (!(width > 0 && height > 0) || !node || !this.cameraNode || !this.lens) return;
		const gizmos = this.gizmos;
		if (!gizmos) return;

		const world = node.worldMatrix(), eye = this.cameraNode.worldMatrix();
		const depth = (world._41 - eye._41) * eye._31 + (world._42 - eye._42) * eye._32 +
			(world._43 - eye._43) * eye._33;
		const size = Math.max(depth, this.lens.nearClip) * Math.tan(this.lens.fov / 2) * 0.16;
		drawSelectedGizmos(gizmos, { node, aspect: width / height, handleSize: Number.isFinite(size) && size > 0 ? size : 1 });
		if (!brushPoint && !this.brushing()) {
			const rect = globalThis.__vibeUI.document.getElementById(viewportId)?.getBoundingClientRect();
			if (rect) this.transformGizmo(rect.width, rect.height)?.draw(gizmos, highlightedHandle);
		}
		if (brushPoint) {
			gizmos.matrix = Matrix.identity();
			gizmos.depthTest = false;
			gizmos.color = new Color(0.35, 0.85, 1);
			gizmos.drawWireCircle(brushPoint, terrainBrush.radius());
		}
	}

	newDocument(kind: DocumentKind) {
		if (!hasProject()) return;
		beforeLeaving(() => {
			this.showDocument(createDocument(kind));
			markDirty();
		});
	}

	openDocument(path: string, kind?: DocumentKind) {
		if (!isDocumentPath(path)) return;
		if (document().path === path) return;
		beforeLeaving(() => {
			try {
				this.showDocument(projects.readDocument(path, kind));
			} catch (error) {
				setDocumentError(errorMessage(error));
			}
		});
	}

	save(afterSave?: () => void) {
		if (!hasProject()) return;
		const current = document();
		if (current.path) {
			if (this.saveTo(current.path)) afterSave?.();
		} else {
			setDocumentError("");
			setSaveRequest({ kind: current.kind, afterSave });
		}
	}

	saveTo(path: string) {
		const current = document();
		try {
			const saved = projects.saveDocument(path, current.kind, current.root, current.hash, current.resources);
			// The root stays mounted so saving retains selection and inspector focus.
			current.path = saved.path;
			current.hash = saved.hash;
			setDocumentError("");
			setDirty(false);
			updateProject();
			return true;
		} catch (error) {
			setDocumentError(errorMessage(error));
			return false;
		}
	}

	instantiatePrefab(path: string) {
		const current = document();
		if (current.kind !== "scene") return;
		const parent = selection()?.value ?? current.root;
		if (!this.canEdit(parent)) return;
		try {
			const saved = projects.readDocument(path, "prefab");
			const index = parent.childCount();
			parent.addChild(saved.root);
			current.resources.absorb(saved.resources);
			this.refreshReferences();
			batch(() => { select(sceneItem(saved.root, parent, index)); refreshHierarchy(); });
			setDocumentError("");
		} catch (error) {
			setDocumentError(errorMessage(error));
		}
	}

	refreshReferences() {
		if (!hasProject()) return;
		const current = document();
		setResourceIssues(projects.applySceneReferences(current.root, current.resources));
		setResourceRevision(value => value + 1);
	}

	resourceEdited() {
		markDirty();
		this.refreshReferences();
	}

	createAsset(kind: "prefab" | "material", path: string) {
		try {
			if (kind === "material") projects.createMaterial(path);
			else {
				const prefab = createDocument("prefab");
				prefab.root.setName(basename(path).slice(0, -documentSuffix.length));
				projects.saveDocument(path, prefab.kind, prefab.root, undefined, prefab.resources);
			}
			batch(() => {
				updateProject();
				selectAsset(path);
				select(undefined);
				setAssetCreation(undefined);
			});
		} catch (error) {
			setAssetCreationError(errorMessage(error));
		}
	}

	returnToProjects() {
		beforeLeaving(() => {
			const error = projects.closeProject();
			if (error) setDocumentError(error);
			else {
				this.showDocument(createDocument("prefab"));
				updateProject();
				leaveEditor();
			}
		});
	}

	private showDocument(next: Document) {
		if (document() !== next) document().root.removeFromParent();
		const scene = app.sceneRoot();
		if (scene && !scene.contains(next.root)) scene.addChild(next.root);
		this.gizmos?.clear();
		batch(() => {
			resetTerrainTools();
			setBrushPreview(undefined);
			setSceneError("");
			setDocumentError("");
			setDirty(false);
			setDocument(next);
			setResourceIssues(next.issues ?? []);
			this.resetView();
			select(sceneItem(next.root));
		});
	}

	private canEdit(node: Node) {
		return document().root.contains(node);
	}

	canMoveOrDelete(item: SceneTreeItem) {
		return Boolean(item.parent && this.canEdit(item.value));
	}

	addNode(parent: Node) {
		if (!this.canEdit(parent)) return;
		const index = parent.childCount();
		const node = new Node();
		node.setName("新节点");
		parent.addChild(node);
		batch(() => { select(sceneItem(node, parent, index)); refreshHierarchy(); });
	}

	addComponent(item: SceneTreeItem, constructor: new () => Component) {
		if (!this.canEdit(item.value)) return;
		if (typeof Terrain === "function" && constructor === Terrain) {
			for (let i = 0; i < item.value.componentCount(); i++)
				if (item.value.componentType(i) === "Terrain") return;
		}
		const component = item.value.createComponent(constructor);
		if (!component) return;
		if (typeof Terrain === "function" && constructor === Terrain)
			this.initializeTerrain(item.value, component as Terrain);
		batch(() => { select({ ...item }); refreshHierarchy(); });
	}

	initializeTerrain(node: Node, terrain: Terrain) {
		if (!this.canEdit(node)) return false;
		const loaded = loadDefaultTerrain(terrain);
		if (loaded) { markDirty(); this.focusTerrain(node, terrain); }
		return loaded;
	}

	focusTerrain(node: Node, terrain: Terrain) {
		const x = Math.floor(terrain.cellsX() * 0.5), z = Math.floor(terrain.cellsZ() * 0.5);
		const spacing = terrain.spacing();
		this.center = node.worldMatrix().transformPoint(new Vector3(x * spacing, terrain.height(x, z), z * spacing));
		this.yaw = Math.PI / 4;
		this.pitch = 0.65;
		this.distance = Math.max(8, Math.hypot(x, z) * spacing * 1.65);
		this.aim();
	}

	brushing() {
		transformRevision();
		const terrain = selectedTerrain();
		return terrainBrush.mode() !== "view" && terrain?.brushEditable() ? terrain : undefined;
	}

	transformGizmo(width: number, height: number) {
		const node = selection()?.value;
		if (!node || !this.cameraNode || !this.lens || width <= 0 || height <= 0 || transformTool() === "view") return;
		const camera = new ViewportCamera(this.cameraNode.worldMatrix(), this.lens.fov, this.lens.nearClip,
			this.lens.farClip, width, height);
		return new TransformGizmo(node, camera, transformTool());
	}

	terrainHit(terrain: Terrain, nx: number, ny: number, aspect: number) {
		if (!this.cameraNode || !this.lens) return;
		const world = this.cameraNode.worldMatrix();
		const eye = new Vector3(world._41, world._42, world._43);
		const vertical = Math.tan(this.lens.fov * 0.5);
		const point = world.transformPoint(new Vector3(nx * aspect * vertical, ny * vertical, 1));
		const hit = terrain.raycast(eye, new Vector3(point.x - eye.x, point.y - eye.y, point.z - eye.z));
		return hit.length === 3 ? new Vector3(hit[0], hit[1], hit[2]) : undefined;
	}

	deleteNode(item: SceneTreeItem) {
		const parent = item.parent;
		if (!parent || !this.canMoveOrDelete(item)) return;
		const node = item.value;
		node.removeFromParent();
		this.refreshReferences();
		batch(() => {
			select({ key: nodeKey(parent), value: parent, label: parent.name() });
			refreshHierarchy();
		});
	}

	moveNode(source: SceneTreeItem, parent: Node, index: number) {
		const node = source.value;
		if (!this.canMoveOrDelete(source) || !this.canEdit(parent) || !node.moveTo(parent, index)) return false;
		batch(() => { select({ ...source, parent }); refreshHierarchy(); });
		return true;
	}

	addModel(parent: Node, path: string, name: string) {
		if (!this.canEdit(parent)) return false;
		const mesh = projects.importedMesh(path);
		if (!mesh) return false;
		const box = mesh.bounds();
		let cx = 0, cy = 0, cz = 0, scale = 1;
		if (box.valid()) {
			const min = box.min(), max = box.max();
			cx = (min.x + max.x) * 0.5;
			cy = (min.y + max.y) * 0.5;
			cz = (min.z + max.z) * 0.5;
			const extent = Math.max(max.x - min.x, max.y - min.y, max.z - min.z);
			if (extent > 0) scale = 1 / extent;
		}
		const node = new Node();
		node.setName(name);
		const placed = Matrix.translate(this.center)
			.mul(Matrix.scale(new Vector3(scale, scale, scale)))
			.mul(Matrix.translate(new Vector3(-cx, -cy, -cz)));
		node.setLocal(parent.worldMatrix().inverse().mul(placed));
		const drawable = new InstancedMeshDrawable();
		drawable.setMesh(mesh);
		node.addComponent(drawable);
		const index = parent.childCount();
		parent.addChild(node);
		batch(() => { select(sceneItem(node, parent, index)); refreshHierarchy(); });
		return true;
	}

	resetView() {
		const current = document();
		const authored = current.kind === "scene" ? findCamera(current.root) : undefined;
		if (this.lens) {
			this.lens.fov = authored?.camera.fov ?? Math.PI / 4;
			this.lens.nearClip = authored?.camera.nearClip ?? 0.1;
			this.lens.farClip = authored?.camera.farClip ?? 1000;
		}
		if (authored) {
			const world = authored.node.worldMatrix();
			const len = Math.hypot(world._31, world._32, world._33) || 1;
			const x = world._31 / len, y = world._32 / len, z = world._33 / len;
			this.distance = 10;
			this.yaw = Math.atan2(-x, -z);
			this.pitch = Math.asin(-y);
			this.center = new Vector3(world._41 + x * 10, world._42 + y * 10, world._43 + z * 10);
			this.cameraNode?.setLocal(world);
			return;
		}
		this.yaw = Math.PI / 4;
		this.pitch = 0.65;
		this.center = new Vector3();
		this.distance = 10;
		this.aim();
	}

	orbit(dx: number, dy: number) {
		this.yaw -= dx * 0.008;
		this.pitch = Math.max(0.08, Math.min(1.5, this.pitch + dy * 0.008));
		this.aim();
	}

	pan(dx: number, dy: number, height: number) {
		if (!this.cameraNode || !this.lens || height <= 0) return;
		const camera = this.cameraNode.worldMatrix();
		const scale = this.distance * 2 * Math.tan(this.lens.fov / 2) / height;
		const c = this.center;
		this.center = new Vector3(c.x + (-dx * camera._11 + dy * camera._21) * scale,
			c.y + (-dx * camera._12 + dy * camera._22) * scale, c.z + (-dx * camera._13 + dy * camera._23) * scale);
		this.aim();
	}

	zoom(delta: number) {
		this.distance = Math.max(3, Math.min(500, this.distance * Math.exp(delta * 0.004)));
		this.aim();
	}

	private aim() {
		const r = this.distance * Math.cos(this.pitch);
		const c = this.center;
		this.cameraNode?.lookAt(new Vector3(
			c.x + r * Math.sin(this.yaw), c.y + this.distance * Math.sin(this.pitch), c.z + r * Math.cos(this.yaw),
		), c);
	}
}

export const editor = new EditorScene();

registerInspectorSection("Terrain", props => {
	const terrain = props.component as Terrain;
	return <TerrainInspector node={props.node} terrain={terrain}
		transformRevision={transformRevision()} onEdit={props.onEdit}
		focus={() => editor.focusTerrain(props.node, terrain)}
		initialize={() => editor.initializeTerrain(props.node, terrain)} />;
});

export function bindEditorLeave(leave: () => void) { leaveEditor = leave; }
const prefabFiles = () => assets().filter(entry => !entry.directory && isDocumentPath(entry.path) &&
	projects.documentKind(entry.path) === "prefab");
export function hasPrefabs() { return prefabFiles().length > 0; }
export function canInstantiatePrefab() { return document().kind === "scene" && hasPrefabs(); }
export function hasProject() { return Boolean(project()); }
export function openPrefabDialog() { setPicker("prefab"); }
export function openSceneDialog() { setPicker("scene"); }
export function instantiatePrefabDialog() { setPicker("instantiate"); }
export function openImportDialog(folder?: string) { setProjectDialog({ kind: "import", folder }); }
export function openFolderDialog(folder?: string) { setProjectDialog({ kind: "folder", folder }); }
export { exitRequested };
export function canCloseEditor() {
	cancelTransformDrag?.();
	if (exitRequested()) return true;
	if (confirmChange() || saveRequest() || assetCreation()) return false;
	globalThis.__vibeUI.document.getElementById("editor-menu-file")?.focus();
	if (!dirty()) return true;
	dismissActiveOverlay();
	beforeLeaving(() => setExitRequested(true));
	return false;
}

const [nameRevision, bumpNames] = createSignal(0);

function treeIcon(node: Node, isRoot: boolean) {
	if (isRoot) return { glyph: "\uF5FD", kind: "scene" };
	for (let i = 0; i < node.componentCount(); i++) {
		const type = node.componentType(i);
		if (type === "Camera") return { glyph: "\uF030", kind: "camera" };
		if (type.endsWith("Light")) return { glyph: "\uF0EB", kind: "light" };
		if (type.includes("MeshDrawable")) return { glyph: "\uF1B2", kind: "mesh" };
	}
	return { glyph: "\uF111", kind: "node" };
}

function nodeKey(node: Node) {
	return String(node.id());
}

function sceneItem(node: Node, parent?: Node, index = 0): SceneTreeItem {
	return {
		key: nodeKey(node),
		value: node,
		parent,
		index,
		get label() {
			nameRevision();
			return node.name() || (parent ? `节点 ${index + 1}` : "场景");
		},
		children: node.childCount() ? () => {
			const children: TreeItem<Node>[] = [];
			for (let i = 0; i < node.childCount(); i++) {
				const child = node.child(i);
				if (child && child.editorVisible?.() !== false) children.push(sceneItem(child, node, i));
			}
			return children;
		} : undefined,
	};
}

function dropSlot(target: SceneTreeItem, placement: TreeDropPlacement) {
	if (placement === "inside") return { parent: target.value, index: target.value.childCount() };
	return target.parent && { parent: target.parent, index: target.index + (placement === "after" ? 1 : 0) };
}

const modelLabels: Record<string, string> = {
	teapot: "茶壶", cube: "立方体", sphere: "球体", cylinder: "圆柱", torus: "环面", cone: "圆锥", plane: "平面",
};
const modelRank = Object.keys(modelLabels);

function modelLibrary() {
	return assets().flatMap(entry => {
		if (entry.imported?.kind !== "mesh") return [];
		const path = entry.path;
		const file = path.slice(path.lastIndexOf("/") + 1);
		const key = file.slice(0, -4).toLowerCase();
		return [{ path, key, label: modelLabels[key] ?? file.slice(0, -4) }];
	}).sort((a, b) => {
		const ar = modelRank.indexOf(a.key), br = modelRank.indexOf(b.key);
		return (ar < 0 ? modelRank.length : ar) - (br < 0 ? modelRank.length : br) || a.label.localeCompare(b.label);
	});
}

function SceneTree(props: { node: Node }) {
	const items = createMemo(() => { hierarchyRevision(); return [sceneItem(props.node)]; });
	const [expandRequest, setExpandRequest] = createSignal<{ key: string }>();
	const [context, setContext] = createSignal<{ item: SceneTreeItem; x: number; y: number }>();
	const [submenu, setSubmenu] = createSignal<"component" | "model">();
	const close = () => { setContext(undefined); setSubmenu(undefined); };
	const components = Object.entries(componentTypes()).map(([name, ctor]) => ({ name, ctor }));
	const canDrop = (source: TreeItem<Node>, target: TreeItem<Node>, placement: TreeDropPlacement) => {
		const slot = dropSlot(target as SceneTreeItem, placement);
		return !!slot && source.key !== target.key &&
			!source.value.contains(slot.parent);
	};

	return (
		<>
		<TreeView items={items()} label="节点树" selectedKey={selection()?.key} onSelect={select}
			expandRequest={expandRequest()}
			onContextMenu={(item, event) => {
				select(item);
				setContext({ item: item as SceneTreeItem, x: event.clientX, y: event.clientY });
			}}
			drag={{
				canDrag: item => editor.canMoveOrDelete(item as SceneTreeItem),
				reorder: {
					canDrop,
					drop: (source, target, placement) => {
						const slot = dropSlot(target as SceneTreeItem, placement);
						return !!slot && canDrop(source, target, placement) &&
							editor.moveNode(source as SceneTreeItem, slot.parent, slot.index);
					},
				},
			}}
			renderIcon={entry => {
				const icon = treeIcon(entry.value, !(entry as SceneTreeItem).parent);
				return <span class={`editor-tree-icon editor-node-icon editor-node-icon-${icon.kind}`}
					aria-hidden="true">{icon.glyph}</span>;
			}} />
		<Show when={context()} keyed fallback={<div />}>{menu => {
			const frame = globalThis.__vibeUI.document.body.getBoundingClientRect();
			const models = modelLibrary();
			const rows = () => submenu() === "component" ? components.length + 1 : submenu() === "model" ? models.length + 1 : 4;
			const height = () => Math.min(frame.height, rows() * 28 + 10);
			return (
				<MenuOverlay dismiss={close} initialFocus="editor-node-add">
					<div id="editor-node-menu" class="menu-popup editor-node-menu" role="menu"
						style={{ left: Math.max(0, Math.min(menu.x, frame.width - 208)) + "px",
							top: Math.max(0, Math.min(menu.y, frame.height - height())) + "px",
							"max-height": height() + "px" }}>
						<Show when={submenu() === "component"} fallback={
							<Show when={submenu() === "model"} fallback={<>
								<button id="editor-node-add" class="menu-item" role="menuitem" onClick={() => {
										editor.addNode(menu.item.value);
										setExpandRequest({ key: menu.item.key });
										close();
									}}>添加子节点</button>
								<button id="editor-node-add-model" class="menu-item" role="menuitem"
									disabled={!models.length} onClick={() => setSubmenu("model")}>添加模型…</button>
								<button id="editor-node-add-component" class="menu-item" role="menuitem"
									disabled={!components.length} onClick={() => setSubmenu("component")}>添加组件…</button>
								<button id="editor-node-delete" class="menu-item" role="menuitem"
									disabled={!editor.canMoveOrDelete(menu.item)} onClick={() => { editor.deleteNode(menu.item); close(); }}>删除节点</button>
							</>}>
								<button class="menu-item" onClick={() => setSubmenu(undefined)}>‹ 添加模型</button>
								<For each={models}>{model => (
									<button class="menu-item" role="menuitem" id={"editor-add-model-" + model.path}
										onClick={() => {
											setSceneError(editor.addModel(menu.item.value, model.path, model.label) ? "" : "无法添加" + model.label);
											setExpandRequest({ key: menu.item.key });
											close();
										}}>{model.label}</button>
								)}</For>
							</Show>
						}>
							<button class="menu-item" onClick={() => setSubmenu(undefined)}>‹ 添加组件</button>
							<For each={components}>{component => (
								<button class="menu-item" role="menuitem" id={"editor-add-component-" + component.name}
									onClick={() => { editor.addComponent(menu.item, component.ctor); close(); }}>{component.name}</button>
							)}</For>
						</Show>
					</div>
				</MenuOverlay>
			);
		}}</Show>
		</>
	);
}

const transformTools: readonly { icon: string; label: string; mode?: TransformTool }[] = [
	{ icon: "\uF256", label: "视图平移", mode: "view" },
	{ icon: "\uF0B2", label: "移动", mode: "move" },
	{ icon: "\uF01E", label: "旋转", mode: "rotate" },
	{ icon: "\uF424", label: "缩放", mode: "scale" },
	{ icon: "\uF065", label: "矩形变换" },
	{ icon: "\uF047", label: "组合变换", mode: "transform" },
];

function ViewportToolbar() {
	return (
		<div class="viewport-toolbar" role="toolbar" aria-label="视口工具栏">
			<For each={transformTools}>{tool => {
				const active = () => transformTool() === tool.mode;
				return <button class={active() ? "viewport-tool on" : "viewport-tool"} disabled={!tool.mode} title={tool.label}
					aria-label={tool.label} aria-pressed={tool.mode ? active() : undefined}
					onClick={() => {
						if (!tool.mode) return;
						cancelTransformDrag?.();
						highlightedHandle = undefined;
						setTransformTool(tool.mode);
					}}>{tool.icon}</button>;
			}}</For>
		</div>
	);
}

function SceneViewport() {
	let viewport!: Element;
	type Transform = { node: Node; drag: TransformDrag; changed: boolean };
	let drag: { id: number; x: number; y: number; pan: boolean; terrain?: Terrain; last?: Vector3; transform?: Transform } | undefined;
	const brushTerrain = () => editor.brushing();
	const endDrag = (cancel = false) => {
		const completed = drag;
		drag = undefined;
		if (completed) viewport.releasePointerCapture(completed.id);
		const transform = completed?.transform;
		if (!transform) return;
		cancelTransformDrag = undefined;
		highlightedHandle = undefined;
		if (!transform.changed) return;
		if (cancel) {
			transform.node.setLocal(transform.drag.original);
			refreshTransform();
		} else {
			markDirty();
		}
	};

	function gizmoPointer(event: PointerEvent) {
		const rect = viewport.getBoundingClientRect();
		return { rect, pointer: { x: event.clientX - rect.x, y: event.clientY - rect.y } };
	}

	function hit(event: PointerEvent, terrain: Terrain) {
		const rect = viewport.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0 || event.clientX < rect.left || event.clientX >= rect.right ||
			event.clientY < rect.top || event.clientY >= rect.bottom) return;
		return editor.terrainHit(terrain, (event.clientX - rect.x) * 2 / rect.width - 1,
			1 - (event.clientY - rect.y) * 2 / rect.height, rect.width / rect.height);
	}

	function brushAt(event: PointerEvent, terrain: Terrain) {
		const point = hit(event, terrain);
		setBrushPreview(point ? { terrain, point } : undefined);
		if (!drag || drag.terrain !== terrain || drag.id !== event.pointerId) return;
		if (!point) {
			drag.last = undefined;
			return;
		}
		const last = drag.last;
		if (!last) {
			if (applyTerrainBrush(terrain, point.x, point.z)) markDirty();
			drag.last = point;
			return;
		}
		const dx = point.x - last.x, dz = point.z - last.z;
		const step = Math.max(0.2, terrainBrush.radius() * 0.25);
		const count = Math.min(32, Math.floor(Math.hypot(dx, dz) / step));
		if (count < 1) return;
		for (let i = 1; i <= count; i++)
			if (applyTerrainBrush(terrain, last.x + dx * i / count, last.z + dz * i / count)) markDirty();
		drag.last = point;
	}

	onMount(() => {
		const body = globalThis.__vibeUI.document.body;
		const outside = (event: PointerEvent) => {
			if (event.target !== viewport) {
				setBrushPreview(undefined);
				if (!drag?.transform) highlightedHandle = undefined;
			}
		};
		body.addEventListener("pointermove", outside);
		onCleanup(() => {
			body.removeEventListener("pointermove", outside);
			endDrag(true);
			highlightedHandle = undefined;
			setBrushPreview(undefined);
		});
	});

	return (
		<div class="viewport-frame">
			<div id={viewportId} ref={(node: Element) => { viewport = node; }}
				onPointerDown={(event: PointerEvent) => {
					if (event.button === 2 && drag?.transform) {
						endDrag(true);
						event.preventDefault();
						return;
					}
					if (event.button !== 0 || drag) return;
					const terrain = event.ctrlKey ? undefined : brushTerrain();
					const pan = !event.ctrlKey && transformTool() === "view";
					const { rect, pointer } = gizmoPointer(event);
					const gizmo = !terrain && !event.ctrlKey ? editor.transformGizmo(rect.width, rect.height) : undefined;
					const hit = gizmo?.pick(pointer);
					const active = hit && gizmo?.begin(pointer, hit);
					const node = selection()?.value;
					const transform = active && node ? { node, drag: active, changed: false } : undefined;
					drag = { id: event.pointerId, x: event.clientX, y: event.clientY, terrain, pan, transform };
					viewport.setPointerCapture(event.pointerId);
					event.preventDefault();
					if (transform) {
						cancelTransformDrag = () => endDrag(true);
						highlightedHandle = hit?.handle.id;
						setBrushPreview(undefined);
					} else if (terrain) brushAt(event, terrain);
				}}
				onPointerMove={(event: PointerEvent) => {
					const { rect, pointer } = gizmoPointer(event);
					if (drag?.id === event.pointerId) {
						if (drag.transform) {
							const transform = drag.transform;
							if (selection()?.value.id() !== transform.node.id()) {
								endDrag(true);
								return;
							}
							const local = transform.drag.update(pointer);
							if (local && (local !== transform.drag.original || transform.changed)) {
								transform.node.setLocal(local);
								transform.changed = local !== transform.drag.original;
								refreshTransform();
							}
						} else if (drag.terrain) {
							if (drag.terrain === brushTerrain()) brushAt(event, drag.terrain);
						} else {
							setBrushPreview(undefined);
							const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
							if (drag.pan) editor.pan(dx, dy, rect.height);
							else editor.orbit(dx, dy);
							drag.x = event.clientX;
							drag.y = event.clientY;
						}
					} else {
						const terrain = brushTerrain();
						if (terrain) brushAt(event, terrain);
						highlightedHandle = terrain || event.ctrlKey ? undefined :
							editor.transformGizmo(rect.width, rect.height)?.pick(pointer)?.handle.id;
					}
				}}
				onPointerUp={(event: PointerEvent) => { if (event.button === 0) endDrag(); }}
				onPointerCancel={() => { endDrag(true); setBrushPreview(undefined); highlightedHandle = undefined; }}
				onWheel={event => {
					if (!drag?.transform) {
						setBrushPreview(undefined);
						editor.zoom(event.deltaY);
					}
					event.preventDefault();
				}} />
			<ViewportToolbar />
			<Show when={documentError() || sceneError() || (brushTerrain() ? terrainBrushHint : "")}>
				{status => <div class="viewport-status">
					<span class={documentError() || sceneError() ? "editor-error" : ""}>{status()}</span>
				</div>}
			</Show>
		</div>
	);
}

export function EditorView(props: { leave: () => void; menus: readonly MenuGroup[]; refreshAssets: () => void }) {
	bindEditorLeave(props.leave);
	const inspectedAsset = () => {
		const entry = selectedAssetEntry();
		return entry && !entry.directory ? entry : undefined;
	};
	const closePicker = () => {
		setPicker(undefined);
		globalThis.__vibeUI.document.getElementById("editor-menu-file")?.focus();
	};
	onMount(() => {
		onCleanup(mountEditorDock());
	});
	return (
		<div class="editor-workspace">
			<MenuBar menus={props.menus} />
			<div id="dock-area" class="stage editor-stage">
				<FloatingWindow id="editor-hierarchy" title="节点树" dockOnly>
					<Show when={document()} keyed>
						{current => <SceneTree node={current.root} />}
					</Show>
				</FloatingWindow>
				<FloatingWindow id="editor-inspector" title="检查器" dockOnly>
					<Show when={selection()} keyed fallback={
						<Show when={inspectedAsset()?.path} keyed>
							<AssetInspector entry={inspectedAsset()!} onSaved={() => editor.refreshReferences()} />
						</Show>
					}>
						{item => {
							const current = document();
							return <Inspector node={item.value} resources={current.resources} resourceRevision={resourceRevision()}
								resourceErrors={resourceIssues().filter(issue => issue.node.id() === item.value.id()).map(issue => issue.message)}
								onResourceEdit={() => editor.resourceEdited()}
								onEdit={markDirty} onRename={() => { markDirty(); bumpNames(value => value + 1); }}
								transformRevision={transformRevision()} onTransform={refreshTransform} />;
						}}
					</Show>
				</FloatingWindow>
				<FloatingWindow id="editor-asset-details" title="资源详情" dockOnly>
					<AssetDetails />
				</FloatingWindow>
				<FloatingWindow id="editor-files" title="文件浏览器" dockOnly>
					<FileTree openDocument={path => editor.openDocument(path)} inspectAsset={() => select(undefined)}
						onAssetChange={(operation, source, target) => {
							const current = document();
							const path = current.path;
							if (operation !== "copy" && path && (path === source || path.startsWith(source + "/"))) {
								current.path = target ? target + path.slice(source.length) : undefined;
								if (!target) {
									current.hash = undefined;
									markDirty();
								}
							}
							editor.refreshReferences();
						}}
						createFolder={openFolderDialog} importResource={openImportDialog} refresh={props.refreshAssets}
						createAsset={(kind, folder) => {
							setAssetCreationError("");
							setAssetCreation({ kind, folder });
						}} />
				</FloatingWindow>
				<FloatingWindow id="editor-scene" title="视口" dockOnly>
					<Show when={document()} keyed>
						<SceneViewport />
					</Show>
				</FloatingWindow>
			</div>
			<div class="editor-dialog-slot">
				<Show when={projectDialog()} keyed>{request => (
					<ProjectDialog kind={request.kind} initialFolder={request.folder} close={() => setProjectDialog(undefined)} />
				)}</Show>
				<Show when={picker() === "scene"}>
					<OpenSceneDialog openScene={path => { closePicker(); editor.openDocument(path, "scene"); }}
						close={closePicker} />
				</Show>
				<Show when={picker() === "prefab" || picker() === "instantiate"}>
					<MenuOverlay dismiss={closePicker} modal initialFocus="editor-prefab-cancel">
						<div class="scene-dialog-frame">
							<div class="scene-dialog prefab-dialog" role="dialog" aria-modal="true" aria-label={picker() === "prefab" ? "打开 Prefab" : "实例化 Prefab"}>
								<div class="scene-dialog-title">{picker() === "prefab" ? "打开 Prefab" : "实例化 Prefab"}</div>
								<div class="prefab-list">
									<For each={prefabFiles()}>{entry => (
										<button onClick={() => {
											const mode = picker();
											closePicker();
											if (mode === "prefab") editor.openDocument(entry.path, "prefab");
											else editor.instantiatePrefab(entry.path);
										}}>{entry.path}</button>
									)}</For>
								</div>
								<div class="row scene-dialog-actions">
									<button id="editor-prefab-cancel" onClick={closePicker}>取消</button>
								</div>
							</div>
						</div>
					</MenuOverlay>
				</Show>
				<Show when={confirmChange()} keyed>{change => (
					<MenuOverlay dismiss={() => setConfirmChange(undefined)} modal initialFocus="editor-keep-editing">
						<div class="scene-dialog-frame">
							<div class="scene-dialog document-dialog" role="dialog" aria-modal="true" aria-label="未保存的更改">
								<div class="scene-dialog-title">保存更改？</div>
								<span class="document-dialog-text">{document().path ?? document().root.name()} 有未保存的更改。</span>
								<div class="row scene-dialog-actions">
									<button id="editor-keep-editing" onClick={() => setConfirmChange(undefined)}>取消</button>
									<button onClick={() => { setConfirmChange(undefined); change.run(); }}>放弃更改</button>
									<Show when={hasProject()}>
										<button class="primary-action" onClick={() => { setConfirmChange(undefined); editor.save(change.run); }}>保存</button>
									</Show>
								</div>
							</div>
						</div>
					</MenuOverlay>
				)}</Show>
				<Show when={assetCreation()} keyed>{request => {
					const prefab = request.kind === "prefab";
					const suffix = prefab ? documentSuffix : materialSuffix;
					return <SaveDocumentDialog title={prefab ? "新建 Prefab" : "新建材质"}
						initialName={(prefab ? "新 Prefab" : "新材质") + suffix}
						initialFolder={request.folder} suffix={suffix} error={assetCreationError()}
						save={path => editor.createAsset(request.kind, path)} close={() => setAssetCreation(undefined)} />;
				}}</Show>
				<Show when={saveRequest()} keyed>{request => {
					const name = document().root.name().replace(/[\\/:\x00-\x1f]/g, "_").replace(/^\.+/, "").trim() || request.kind;
					return <SaveDocumentDialog title={request.kind === "scene" ? "保存场景" : "保存 Prefab"}
						initialName={isDocumentPath(name) ? name : name + documentSuffix} error={documentError()} save={path => {
							if (!editor.saveTo(path)) return;
							setSaveRequest(undefined);
							request.afterSave?.();
						}} close={() => { setSaveRequest(undefined); setDocumentError(""); }} />;
				}}</Show>
			</div>
		</div>
	);
}
