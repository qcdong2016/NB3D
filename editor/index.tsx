import { batch, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { AssetDetails } from "./asset-details";
import { FileTree, OpenSceneDialog, SaveDocumentDialog } from "./file-tree";
import { Inspector, MaterialInspector } from "./inspector";
import { applyTerrainBrush, loadDefaultTerrain, resetTerrainTools, TerrainInspector, terrainBrush, terrainBrushHint } from "./terrain";
import { drawSelectedGizmos } from "./gizmos";
import type { Element, PointerEvent } from "./vibe-ui";
import { mountEditorDock } from "./layout";
import { FloatingWindow } from "./ui/floating-window";
import { dismissActiveOverlay, MenuBar, MenuOverlay, type MenuGroup } from "./menu";
import { TreeView, type TreeDropPlacement, type TreeItem } from "./ui/tree-view";
import { assets, project, selectAsset, selectedAssetEntry, updateProject, ProjectDialog } from "./project";
import { projects } from "./project-store";
import { errorMessage } from "./assets/database";
import { materialSuffix } from "./assets/materials";
import { SceneReferences, twoSidedMaterial, type ResourceIssue } from "./scene-references";
import { editorAsset } from "./paths";
import { componentTypes, documentSuffix, isDocumentPath, type DocumentKind } from "./scene-document";
export { default as editorStyles } from "./editor.uss?raw";

const viewportId = "editor-viewport";
type Document = { root: Node; path?: string; hash?: string } & (
	{ kind: "preview" } | { kind: DocumentKind; resources: SceneReferences; issues?: readonly ResourceIssue[] }
);

const [document, setDocument] = createSignal<Document>();
const [dirty, setDirty] = createSignal(false);
const [documentError, setDocumentError] = createSignal("");
const [resourceIssues, setResourceIssues] = createSignal<readonly ResourceIssue[]>([]);
const [resourceRevision, setResourceRevision] = createSignal(0);
const [revealResource, setRevealResource] = createSignal<{ key: string; ancestors: string[] }>();
const [materialFolder, setMaterialFolder] = createSignal<string>();
const [materialError, setMaterialError] = createSignal("");
const [picker, setPicker] = createSignal<"scene" | "prefab" | "instantiate">();
const [projectDialog, setProjectDialog] = createSignal<"import" | "folder">();
const [confirmChange, setConfirmChange] = createSignal<{ run: () => void }>();
const [saveRequest, setSaveRequest] = createSignal<{ kind: DocumentKind; afterSave?: () => void }>();
const [exitRequested, setExitRequested] = createSignal(false);
let leaveEditor = () => {};
const editable = () => document() !== undefined && document()?.kind !== "preview";
const emptyHint = "打开或新建场景或 Prefab";
const markDirty = () => { if (editable()) setDirty(true); };

function beforeLeaving(run: () => void) {
	if (dirty()) setConfirmChange({ run });
	else run();
}
const [selection, select] = createSignal<TreeItem<Node>>();
const [sceneError, setSceneError] = createSignal("");
const [showGizmos, setShowGizmos] = createSignal(true);
const [hierarchyRevision, setHierarchyRevision] = createSignal(0);
const [transformRevision, setTransformRevision] = createSignal(0);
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
		this.resetView();
	}

	prepare(width: number, height: number) {
		this.grid?.addGrid(60, 1, new Color(62 / 255, 62 / 255, 72 / 255));
		this.gizmos?.clear();
		const node = selection()?.value;
		const preview = brushPreview();
		const brushPoint = terrainBrush.mode() !== "view" && preview?.terrain === selectedTerrain() ? preview?.point : undefined;
		if (!(width > 0 && height > 0) || !node || !this.cameraNode || !this.lens || (!showGizmos() && !brushPoint)) return;
		const gizmos = this.gizmos;
		if (!gizmos) return;

		if (showGizmos()) {
			const world = node.worldMatrix(), eye = this.cameraNode.worldMatrix();
			const depth = (world._41 - eye._41) * eye._31 + (world._42 - eye._42) * eye._32 +
				(world._43 - eye._43) * eye._33;
			const size = Math.max(depth, this.lens.nearClip) * Math.tan(this.lens.fov / 2) * 0.16;
			drawSelectedGizmos(gizmos, { node, aspect: width / height, handleSize: Number.isFinite(size) && size > 0 ? size : 1 });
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
			const root = new Node();
			root.setName(kind === "scene" ? "新场景" : "新 Prefab");
			this.showDocument({ kind, root, resources: new SceneReferences() });
			markDirty();
		});
	}

	openDocument(path: string, kind?: DocumentKind, bundled = false) {
		if (!isDocumentPath(path)) return;
		if (document()?.path === path) return;
		beforeLeaving(() => {
			try {
				const saved = !bundled && hasProject() ? projects.readDocument(path, kind) : undefined;
				if (saved) {
					this.showDocument(saved);
				} else {
					const root = app.loadScene(path);
					if (!root) throw new Error("无法预览场景 " + path);
					this.showDocument({ kind: "preview", root, path });
				}
			} catch (error) {
				setDocumentError(errorMessage(error));
			}
		});
	}

	save(afterSave?: () => void) {
		const current = document();
		if (!current || current.kind === "preview") return;
		if (current.path) {
			if (this.saveTo(current.path)) afterSave?.();
		} else {
			setDocumentError("");
			setSaveRequest({ kind: current.kind, afterSave });
		}
	}

	saveTo(path: string) {
		const current = document();
		if (!current || current.kind === "preview") return false;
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
		if (current?.kind !== "scene") return;
		const parent = selection()?.value ?? current.root;
		if (!this.canEdit(parent)) return;
		try {
			const saved = projects.readDocument(path, "prefab");
			if (!saved) throw new Error("无法打开 Prefab " + path);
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
		const current = document();
		if (!current || current.kind === "preview") return;
		setResourceIssues(projects.applySceneReferences(current.root, current.resources));
		setResourceRevision(value => value + 1);
	}

	resourceEdited() {
		markDirty();
		this.refreshReferences();
	}

	createMaterial(path: string) {
		try {
			projects.createMaterial(path);
			batch(() => {
				updateProject();
				selectAsset(path);
				select(undefined);
				setMaterialFolder(undefined);
			});
		} catch (error) {
			setMaterialError(errorMessage(error));
		}
	}

	locateResourceIssue() {
		const current = document();
		if (!current) return;
		const nodes = [...new Map(resourceIssues().map(issue => [issue.node.id(), issue.node])).values()];
		if (!nodes.length) return;
		const index = nodes.findIndex(node => node.id() === selection()?.value.id());
		const target = nodes[(index + 1) % nodes.length];
		function find(item: SceneTreeItem, ancestors: string[]): boolean {
			if (item.value.id() === target.id()) {
				setRevealResource({ key: item.key, ancestors });
				select(item);
				return true;
			}
			return item.children?.().some(child => find(child as SceneTreeItem, [...ancestors, item.key])) ?? false;
		}
		find(sceneItem(current.root), []);
	}

	closeDocument() {
		beforeLeaving(() => this.showDocument());
	}

	returnToProjects() {
		beforeLeaving(() => {
			const error = projects.closeProject();
			if (error) setDocumentError(error);
			else {
				this.showDocument();
				updateProject();
				leaveEditor();
			}
		});
	}

	private showDocument(next?: Document) {
		document()?.root.removeFromParent();
		const scene = app.sceneRoot();
		if (next && scene && !scene.contains(next.root)) scene.addChild(next.root);
		app.setSceneViewport(next ? viewportId : "");
		this.gizmos?.clear();
		batch(() => {
			resetTerrainTools();
			setBrushPreview(undefined);
			setSceneError("");
			setDocumentError("");
			setDirty(false);
			select(undefined);
			setDocument(next);
			setResourceIssues(next && next.kind !== "preview" ? next.issues ?? [] : []);
			setRevealResource(undefined);
			this.resetView();
			if (next && next.kind !== "preview") select(sceneItem(next.root));
		});
	}

	private canEdit(node: Node) {
		const current = document();
		return Boolean(current && editable() && current.root.contains(node));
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

	addPrimitive(name: string) {
		const current = document();
		if (!current || current.kind === "preview") return false;
		const mesh = ResourceCache.load(Mesh, "builtin:" + name);
		if (!mesh) return false;
		const node = new Node();
		node.setName(name);
		const worldPosition = new Vector3(this.center.x, this.center.y + (name === "plane" ? 0 : 0.5), this.center.z);
		const position = current.root.worldMatrix().inverse().transformPoint(worldPosition);
		node.setLocal(Matrix.translate(position));
		const drawable = new InstancedMeshDrawable();
		drawable.setMesh(mesh);
		node.addComponent(drawable);
		const parent = current.root;
		const index = parent.childCount();
		parent.addChild(node);
		if (name === "plane") {
			current.resources.setMaterial(node, 0, 0, twoSidedMaterial);
			this.refreshReferences();
		}
		batch(() => { select(sceneItem(node, parent, index)); refreshHierarchy(); });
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
		const node = selection()?.value, terrain = selectedTerrain();
		if (node && terrain?.patchCount()) {
			this.focusTerrain(node, terrain);
			return;
		}
		const current = document();
		const authored = current && current.kind !== "prefab" ? findCamera(current.root) : undefined;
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

export function bindEditorLeave(leave: () => void) { leaveEditor = leave; }
const prefabFiles = () => assets().filter(entry => !entry.directory && isDocumentPath(entry.path) &&
	projects.documentKind(entry.path) === "prefab");
export function hasPrefabs() { return prefabFiles().length > 0; }
export function hasDocument() { return Boolean(document()); }
export function canSaveDocument() { return editable(); }
export function canInstantiatePrefab() { return document()?.kind === "scene" && hasPrefabs(); }
export function hasProject() { return Boolean(project()); }
export function openPrefabDialog() { setPicker("prefab"); }
export function openSceneDialog() { setPicker("scene"); }
export function instantiatePrefabDialog() { setPicker("instantiate"); }
export function openImportDialog() { setProjectDialog("import"); }
export function openFolderDialog() { setProjectDialog("folder"); }
export { exitRequested };
export function canCloseEditor() {
	if (exitRequested()) return true;
	if (confirmChange() || saveRequest() || materialFolder()) return false;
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
		return editable() && !!slot && source.key !== target.key &&
			!source.value.contains(slot.parent);
	};

	return (
		<>
		<TreeView items={items()} label="节点树" selectedKey={selection()?.key} onSelect={select}
			expandRequest={revealResource() ?? expandRequest()}
			onContextMenu={editable() ? (item, event) => {
				select(item);
				setContext({ item: item as SceneTreeItem, x: event.clientX, y: event.clientY });
			} : undefined}
			drag={editable() ? {
				canDrag: item => editor.canMoveOrDelete(item as SceneTreeItem),
				reorder: {
					canDrop,
					drop: (source, target, placement) => {
						const slot = dropSlot(target as SceneTreeItem, placement);
						return !!slot && canDrop(source, target, placement) &&
							editor.moveNode(source as SceneTreeItem, slot.parent, slot.index);
					},
				},
			} : undefined}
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
										setRevealResource(undefined);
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
											setRevealResource(undefined);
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

const primitiveTools = [
	{ name: "cube", icon: "\uF1B2", label: "添加立方体" },
	{ name: "sphere", icon: "\uF111", label: "添加球体" },
	{ name: "plane", icon: "\uF45C", label: "添加平面" },
];

function ViewportToolbar(props: { showHint: boolean; canEdit: boolean }) {
	const [hovered, setHovered] = createSignal("");
	const button = (id: string, glyph: string, label: string, run: () => void, pressed?: () => boolean) => (
		<button id={id} class={pressed?.() ? "viewport-tool on" : "viewport-tool"} aria-label={label}
			aria-pressed={pressed ? (pressed() ? "true" : "false") : undefined} title={label}
			onMouseEnter={() => setHovered(label)} onMouseLeave={() => setHovered("")} onClick={run}>{glyph}</button>
	);
	const status = () => documentError() || sceneError() || hovered() || (props.showHint ? terrainBrushHint : "");
	return <>
		<div class="viewport-toolbar" role="toolbar" aria-label="视口工具栏">
			{button("editor-reset-view", "\uF021", "重置视角", () => editor.resetView())}
			{button("editor-gizmos", "\uF05B", "切换 Gizmos", () => setShowGizmos(!showGizmos()), showGizmos)}
			<Show when={props.canEdit}>
				<Show when={resourceIssues().length > 0}>
					<button id="editor-locate-resource" class="viewport-tool viewport-resource-issues" title="定位缺失资源"
						aria-label="定位缺失资源" onClick={() => editor.locateResourceIssue()}>缺失 {resourceIssues().length}</button>
				</Show>
				<div class="viewport-tool-separator" />
				<For each={primitiveTools}>{tool => button("editor-add-" + tool.name, tool.icon, tool.label,
					() => setSceneError(editor.addPrimitive(tool.name) ? "" : "无法" + tool.label))}</For>
			</Show>
		</div>
		<Show when={status()}>
			<div class="viewport-tool-status"><span class={documentError() || sceneError() ? "editor-error" : ""}>{status()}</span></div>
		</Show>
	</>;
}

function SceneViewport(props: { canEdit: boolean }) {
	let viewport!: Element;
	let drag: { id: number; x: number; y: number; terrain?: Terrain; last?: Vector3 } | undefined;
	const brushTerrain = () => {
		transformRevision();
		const terrain = selectedTerrain();
		return props.canEdit && terrainBrush.mode() !== "view" && terrain?.brushEditable() ? terrain : undefined;
	};
	const endDrag = () => {
		if (drag) viewport.releasePointerCapture(drag.id);
		drag = undefined;
	};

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
			if (event.target !== viewport) setBrushPreview(undefined);
		};
		body.addEventListener("pointermove", outside);
		onCleanup(() => {
			body.removeEventListener("pointermove", outside);
			endDrag();
			setBrushPreview(undefined);
		});
	});

	return (
		<div class="viewport-frame">
			<div id={viewportId} ref={(node: Element) => { viewport = node; }}
				onPointerDown={(event: PointerEvent) => {
					if (event.button !== 0 || drag) return;
					const terrain = event.ctrlKey ? undefined : brushTerrain();
					drag = { id: event.pointerId, x: event.clientX, y: event.clientY, terrain };
					viewport.setPointerCapture(event.pointerId);
					event.preventDefault();
					if (terrain) brushAt(event, terrain);
				}}
				onPointerMove={(event: PointerEvent) => {
					if (drag?.id === event.pointerId && !drag.terrain) {
						setBrushPreview(undefined);
						editor.orbit(event.clientX - drag.x, event.clientY - drag.y);
						drag.x = event.clientX;
						drag.y = event.clientY;
					} else if (drag?.terrain) {
						if (drag.terrain === brushTerrain()) brushAt(event, drag.terrain);
					} else {
						const terrain = brushTerrain();
						if (terrain) brushAt(event, terrain);
					}
				}}
				onPointerUp={(event: PointerEvent) => { if (event.button === 0) endDrag(); }}
				onPointerCancel={() => { endDrag(); setBrushPreview(undefined); }}
				onWheel={event => { setBrushPreview(undefined); editor.zoom(event.deltaY); event.preventDefault(); }} />
			<ViewportToolbar showHint={Boolean(brushTerrain())} canEdit={props.canEdit} />
		</div>
	);
}

export function EditorView(props: { leave: () => void; menus: readonly MenuGroup[] }) {
	bindEditorLeave(props.leave);
	const materialGuid = () => {
		const entry = selectedAssetEntry();
		return entry?.importer === "MaterialImporter" ? entry.guid : undefined;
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
					<Show when={document()} keyed fallback={<span class="editor-hint">{emptyHint}</span>}>
						{current => <SceneTree node={current.root} />}
					</Show>
				</FloatingWindow>
				<FloatingWindow id="editor-inspector" title="检查器" dockOnly>
					<Show when={editable() && selection()} keyed fallback={
						<Show when={materialGuid()} keyed fallback={<span class="editor-hint">{
							document()?.kind === "preview" ? "场景预览为只读" : document() ? "选择节点或材质" : emptyHint
						}</span>}>
							{guid => <MaterialInspector guid={guid} onSaved={() => editor.refreshReferences()} />}
						</Show>
					}>
						{item => {
							const current = document();
							if (!current || current.kind === "preview") return;
							return <Inspector node={item.value} resources={current.resources} resourceRevision={resourceRevision()}
								resourceErrors={resourceIssues().filter(issue => issue.node.id() === item.value.id()).map(issue => issue.message)}
								onResourceEdit={() => editor.resourceEdited()}
								onEdit={markDirty} onRename={() => { markDirty(); bumpNames(value => value + 1); }}
								onTransform={() => { markDirty(); setTransformRevision(value => value + 1); setBrushPreview(undefined); }}
								terrain={terrain => <TerrainInspector node={item.value} terrain={terrain}
									transformRevision={transformRevision()} onEdit={markDirty}
									focus={() => editor.focusTerrain(item.value, terrain)}
									initialize={() => editor.initializeTerrain(item.value, terrain)} />} />;
						}}
					</Show>
				</FloatingWindow>
				<FloatingWindow id="editor-asset-details" title="资源详情" dockOnly>
					<AssetDetails />
				</FloatingWindow>
				<FloatingWindow id="editor-files" title="文件浏览器" dockOnly>
					<FileTree openDocument={path => editor.openDocument(path)} selectMaterial={() => select(undefined)}
						createMaterial={folder => { setMaterialError(""); setMaterialFolder(folder); }} />
				</FloatingWindow>
				<FloatingWindow id="editor-scene" title="视口" dockOnly>
					<Show when={document()} keyed fallback={<div class="viewport-empty">
						<Show when={documentError()}><span class="editor-error" role="alert">{documentError()}</span></Show>
						<Show when={hasProject()} fallback={<button onClick={openSceneDialog}>打开场景</button>}>
							<button id="editor-viewport-new-scene" class="primary-action" onClick={() => editor.newDocument("scene")}>新建场景</button>
							<button id="editor-viewport-new-prefab" onClick={() => editor.newDocument("prefab")}>新建 Prefab</button>
						</Show>
					</div>}>{current => <SceneViewport canEdit={current.kind !== "preview"} />}</Show>
				</FloatingWindow>
			</div>
			<div class="editor-dialog-slot">
				<Show when={projectDialog()} keyed>{kind => (
					<ProjectDialog kind={kind} close={() => setProjectDialog(undefined)} />
				)}</Show>
				<Show when={picker() === "scene"}>
					<OpenSceneDialog openScene={path => { closePicker(); editor.openDocument(path, "scene"); }}
						openSample={() => { closePicker(); editor.openDocument(editorAsset("scene/multi-light.prefab"), "scene", true); }}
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
								<span class="document-dialog-text">{document()?.path ?? document()?.root.name()} 有未保存的更改。</span>
								<div class="row scene-dialog-actions">
									<button id="editor-keep-editing" onClick={() => setConfirmChange(undefined)}>取消</button>
									<button onClick={() => { setConfirmChange(undefined); change.run(); }}>放弃更改</button>
									<button class="primary-action" onClick={() => { setConfirmChange(undefined); editor.save(change.run); }}>保存</button>
								</div>
							</div>
						</div>
					</MenuOverlay>
				)}</Show>
				<Show when={materialFolder()} keyed>{folder => (
					<SaveDocumentDialog title="新建材质" initialName={"新材质" + materialSuffix} initialFolder={folder} suffix={materialSuffix}
						error={materialError()} save={path => editor.createMaterial(path)} close={() => setMaterialFolder(undefined)} />
				)}</Show>
				<Show when={saveRequest()} keyed>{request => {
					const name = document()?.root.name().replace(/[\\/:\x00-\x1f]/g, "_").replace(/^\.+/, "").trim() || request.kind;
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
