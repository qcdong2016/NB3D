import type { PrefabAction } from "./prefab";
import { standardMaterial } from "../../../core/editor/assets/materials";
import { cancelPointerDrag } from "../ui/drag";
import type { DraggedAsset } from "../assets/drag";
import { t } from "../i18n";
import { text } from "../text";
import { assetReference, subassetReference, type AssetReference } from "../assets/reference";
import { batch, createMemo, createSignal } from "solid-js";
import { errorMessage } from "../assets/database";
import { dismissActiveOverlay } from "../menu";
import { assets, hasProject, updateProject } from "../project/state";
import { projects } from "../project/store";
import { logEditor } from "../workspace/console-log";
import { activateDockTab, focusDockContent } from "../ui/docking";
import type { TreeRevealRequest } from "../ui/tree-view";
import { drawSelectedGizmos } from "./gizmos";
import { HierarchyModel, InspectedNode } from "./hierarchy-model";
import { nodeKey, type SceneTreeItem } from "./hierarchy-items";
import { documentKind, isDocumentPath, type DocumentKind } from "./scene-document";
import { SceneReferences, type ResourceIssue } from "./scene-references";
import { sceneComponentExtensions } from "./component-extensions";
import { editorLayer } from "./layers";
import { terrainTools } from "./terrain-tools";
import { instantiateMeshPart, modelBounds } from "../../../core/editor/assets/model";
import { TransformGizmo, ViewportCamera } from "./transform-gizmo";
import { transformTool, viewportInteraction } from "./viewport-state";

export const viewportId = "editor-viewport";
type Document = {
	root: Node;
	path?: string;
	hash?: string;
	kind: DocumentKind;
	resources: SceneReferences;
	issues?: readonly ResourceIssue[];
};

export function createDocument(kind: DocumentKind): Document {
	const root = new Node();
	root.setName(kind === "scene" ? t(text.defaultSceneName) : t(text.defaultPrefabName));
	if (kind === "scene") {
		const camera = new Node();
		camera.setName(t(text.camera));
		camera.lookAt(new Vector3(0, 3, -8), new Vector3());
		camera.createComponent(Camera);
		root.addChild(camera);
	}
	return { kind, root, resources: new SceneReferences(kind) };
}

const [editDocument, setDocument] = createSignal(createDocument("scene"));
const [runtimeDocument, setRuntimeDocument] = createSignal<Document>();
const document = createMemo(() => runtimeDocument() ?? editDocument());
export { editDocument, runtimeDocument };
const [dirty, setDirty] = createSignal(false);
export const [documentError, setDocumentError] = createSignal("");
const [resourceIssues, setResourceIssues] = createSignal<readonly ResourceIssue[]>([]);
export const [confirmChange, setConfirmChange] = createSignal<{ run: () => void }>();
export const [saveRequest, setSaveRequest] = createSignal<{ kind: DocumentKind; afterSave?: () => void }>();
const [exitRequested, setExitRequested] = createSignal(false);
let leaveEditor = () => {};
export const markDirty = () => { if (!runtimeDocument()) setDirty(true); };

function beforeLeaving(run: () => void) {
	if (runtimeDocument()) return;
	cancelPointerDrag();
	if (dirty()) setConfirmChange({ run });
	else run();
}
const [selectedNodes, setSelectedNodes] = createSignal<readonly Node[]>([]);
const selection = createMemo(() => selectedNodes().at(-1));
export { selectedNodes };
const [nodeReveal, setNodeReveal] = createSignal<TreeRevealRequest>();
export { selection, nodeReveal };
export function reportSceneError(error: unknown, path = document().path) {
	const message = error instanceof Error ? error.stack ?? error.message : String(error);
	logEditor("error", path ?? t(text.scene), message);
}

export const hierarchy = createMemo(() => new HierarchyModel(document().root, visible => {
	const remaining = selectedNodes().filter(visible);
	if (remaining.length === selectedNodes().length) return;
	if (!remaining.includes(selection()!)) cancelPointerDrag();
	selectNodes(remaining);
}));
// Only traverse authored nodes when the hierarchy changes. Terrain patches and
// runtime vegetation are implementation details, even when they contain meshes.
const markers = createMemo(() => {
	hierarchy().structure.track();
	const nodes = [document().root];
	const result: { node: Node; camera: boolean }[] = [];
	for (const node of nodes) {
		for (let i = 0; i < node.componentCount(); ++i) {
			const type = node.componentType(i);
			if (type === "Camera" || type.endsWith("Light")) {
				result.push({ node, camera: type === "Camera" });
				break;
			}
		}
		for (let i = 0; i < node.childCount(); ++i) {
			const child = node.child(i);
			if (child?.editorVisible()) nodes.push(child);
		}
	}
	return result;
});

export const inspected = createMemo(() => {
	const node = selection();
	return node && new InspectedNode(node);
});

export function select(node?: Node) {
	selectNodes(node ? [node] : []);
}

// The last selected node owns the inspector and transform handles.
export function selectNodes(nodes: readonly Node[], mode: "replace" | "append" | "toggle" = "replace", reveal = false) {
	const next = new Map<number, Node>();
	if (mode !== "replace") for (const node of selectedNodes()) next.set(node.id(), node);
	for (const node of nodes) {
		const removed = next.delete(node.id());
		if (!removed || mode !== "toggle") next.set(node.id(), node);
	}
	const values = [...next.values()];
	batch(() => {
		setSelectedNodes(values);
		setNodeReveal(undefined);
		const primary = values.at(-1);
		if (reveal && primary) locateNode(primary, false);
	});
}

export function locateNode(node: Node, activate = true) {
	const root = document().root;
	if (!root.contains(node) || !node.editorVisible()) return;
	const rootId = root.id();
	const ancestors = new Set<string>();
	for (const target of activate ? [node] : selectedNodes()) {
		if (target.id() === rootId) continue;
		for (let current = target.parent(); current; current = current.parent()) {
			if (!current.editorVisible()) return;
			const key = nodeKey(current);
			if (ancestors.has(key)) break;
			ancestors.add(key);
			if (current.id() === rootId) break;
		}
	}
	batch(() => {
		if (activate) activateDockTab("editor-hierarchy");
		setNodeReveal({ key: nodeKey(node), ancestors: [...ancestors] });
	});
}

export function handleEditorEscape() {
	return cancelPointerDrag() || dismissActiveOverlay();
}
const [brushPreview, setBrushPreview] = createSignal<{ terrain: Component; point: Vector3 }>();
const selectedTerrain = createMemo(() => {
	inspected()?.components.track();
	const node = selection();
	return node ? terrainTools.find(node) : undefined;
});

export function findCamera(node: Node): { node: Node; camera: Camera } | undefined {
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

function modelDropItem(entry: DraggedAsset) {
	if (!entry.subassets || !entry.artifact) return;
	const item = entry.subasset ?? entry.subassets?.find(child => child.kind === "prefab");
	if (item?.kind === "prefab" || item?.kind === "mesh") return item;
}

class EditorScene {
	editView!: Viewport;
	private restoreEditView?: () => void;
	private cameraNode?: Node;
	private lens?: Camera;
	private gizmos?: Gizmos;
	private readonly helpers = new Node();
	private grid?: DebugRenderer;
	private center = new Vector3();
	private yaw = 0;
	private pitch = 0;
	private distance = 0;
	private lastFlight?: number;
	private flightSpeed = 5;

	start() {
		const viewport = app.mainViewport();
		const scene = viewport?.sceneRoot();
		if (!viewport || !scene) return;
		scene.setName(t(text.scene));
		this.editView = viewport.createView()!;
		this.helpers.setName("Gizmos");
		this.helpers.setEditorVisible(false);
		this.helpers.layer = editorLayer;
		scene.addChild(this.helpers);
		this.grid = this.helpers.createComponent(DebugRenderer);
		this.gizmos = this.grid && Gizmos.create(this.grid);
		const camera = this.cameraNode = new Node();
		camera.setName(t(text.editorCamera));
		const lens = this.lens = new Camera();
		lens.farClip = 1000;
		lens.cullingMask = -1;
		camera.addComponent(lens);
		viewport.setCamera(lens);
		this.showDocument(document());
	}

	get sceneCamera() { return this.lens!; }

	private projectedMarkers(width: number, height: number) {
		if (!this.helpersVisible() || !this.lens || !this.cameraNode) return [];
		const eye = this.cameraNode.worldMatrix(), lens = this.lens;
		const camera = new ViewportCamera(eye, lens.fov, lens.nearClip, lens.farClip, width, height);
		return markers().flatMap(({ node, camera: isCamera }) => {
			if (!(lens.cullingMask & (1 << node.layer))) return [];
			const m = node.worldMatrix();
			const center = new Vector3(m._41, m._42, m._43);
			const p = camera.project(center);
			if (!p || p.x < 0 || p.y < 0 || p.x >= width || p.y >= height) return [];
			const unit = camera.unitsPerPixel(center)!;
			return [{ node, isCamera, p, center, unit }];
		}).sort((a, b) => b.unit - a.unit);
	}

	pick(start: { x: number; y: number }, end: { x: number; y: number }, width: number, height: number, box: boolean) {
		const hits = new Map<number, Node>();
		const root = document().root;
		const icons = this.projectedMarkers(width, height).filter(({ p }) => box
			? p.x >= Math.min(start.x, end.x) && p.x <= Math.max(start.x, end.x) &&
				p.y >= Math.min(start.y, end.y) && p.y <= Math.max(start.y, end.y)
			: Math.hypot(p.x - start.x, p.y - start.y) <= 9);
		if (!box && icons.length) return [icons[icons.length - 1].node];
		const pixels = app.mainViewport()?.pick(start.x / width, start.y / height, end.x / width, end.y / height);
		for (const hit of pixels ?? []) {
			if (!hit) continue;
			let owner: Node | undefined = hit;
			let current: Node | undefined = hit;
			while (current && current.id() !== root.id()) {
				if (!current.editorVisible()) owner = current.parent();
				current = current.parent();
			}
			if (!current || !owner || (owner.id() === root.id() && hit.id() !== root.id())) continue;
			hits.set(owner.id(), owner);
		}
		for (const { node } of icons) hits.set(node.id(), node);
		const nodes = [...hits.values()];
		// A strip of ground behind the objects should not take over the inspector.
		const objects = nodes.filter(node => !terrainTools.find(node));
		return box && objects.length ? objects : nodes;
	}

	prepare(width: number, height: number) {
		if (this.lastFlight !== undefined) this.fly(this.lastFlight);
		this.gizmos?.clear();
		if (!this.helpersVisible()) return;
		const node = selection();
		const preview = brushPreview();
		const brushPoint = terrainTools.brush.mode() !== "view" && preview?.terrain === selectedTerrain() ? preview?.point : undefined;
		if (!(width > 0 && height > 0) || !this.cameraNode || !this.lens) return;
		const gizmos = this.gizmos;
		if (!gizmos) return;

		const eye = this.cameraNode.worldMatrix();
		this.grid?.addAdaptiveGrid(new Vector3(eye._41, eye._42, eye._43), this.lens.farClip,
			new Color(0.60, 0.65, 0.74, 0.42));
		const rect = globalThis.__nb3dUI.document.getElementById(viewportId)?.getBoundingClientRect();
		if (rect && rect.width > 0 && rect.height > 0) {
			gizmos.matrix = Matrix.identity();
			gizmos.depthTest = false;
			for (const { node: marker, isCamera, center, unit } of this.projectedMarkers(rect.width, rect.height)) {
				gizmos.color = selectedNodes().some(n => n.id() === marker.id()) ? new Color(1, 0.65, 0.12)
					: isCamera ? new Color(0.55, 0.85, 1) : new Color(1, 0.93, 0.54);
				const point = (x: number, y: number) => new Vector3(center.x + unit * (x * eye._11 + y * eye._21),
					center.y + unit * (x * eye._12 + y * eye._22), center.z + unit * (x * eye._13 + y * eye._23));
				const path = isCamera ? [[3, -2], [3, -5], [-8, -5], [-8, 5], [3, 5], [3, 2], [8, 5], [8, -5], [3, -2], [3, 2]]
					: [[0, 6], [6, 0], [0, -6], [-6, 0], [0, 6]];
				for (let i = 1; i < path.length; ++i)
					gizmos.drawLine(point(path[i - 1][0], path[i - 1][1]), point(path[i][0], path[i][1]));
			}
		}
		if (!node) return;
		for (const selected of selectedNodes()) {
			const world = selected.worldMatrix();
			const depth = (world._41 - eye._41) * eye._31 + (world._42 - eye._42) * eye._32 +
				(world._43 - eye._43) * eye._33;
			const size = Math.max(depth, this.lens.nearClip) * Math.tan(this.lens.fov / 2) * 0.16;
			drawSelectedGizmos(gizmos, { node: selected, aspect: width / height, handleSize: Number.isFinite(size) && size > 0 ? size : 1 });
		}
		if (!brushPoint && !this.brushing()) {
			if (rect) this.transformGizmo(rect.width, rect.height)?.draw(gizmos, viewportInteraction.highlightedHandle);
		}
		const placement = terrainTools.placement;
		if (placement?.active()) {
			const terrain = this.brushing();
			if (terrain) placement.draw(gizmos, terrain, brushPoint);
		} else if (brushPoint) {
			gizmos.matrix = Matrix.identity();
			gizmos.depthTest = false;
			gizmos.color = new Color(0.35, 0.85, 1);
			gizmos.drawWireCircle(brushPoint, terrainTools.brush.radius());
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
				this.showDocument(projects.readDocument(`res://${path}`, kind));
			} catch (error) {
				reportSceneError(error, path);
			}
		});
	}

	save(afterSave?: () => void) {
		if (runtimeDocument() || !hasProject()) return;
		const current = document();
		if (current.path) {
			if (this.saveTo(current.path)) afterSave?.();
		} else {
			setDocumentError("");
			setSaveRequest({ kind: current.kind, afterSave });
		}
	}

	saveTo(path: string) {
		if (runtimeDocument()) return false;
		const current = editDocument();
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
			reportSceneError(error, path);
			setDocumentError(errorMessage(error));
			return false;
		}
	}

	instantiatePrefab(path: string, parent = selection() ?? document().root, index = parent.childCount(), worldPosition?: Vector3) {
		if (!this.canEdit(parent) || runtimeDocument()) return false;
		try {
			const source = projects.sourceReference(path);
			if (!source) throw new Error(t(text.documentNotFound) + " " + path);
			const saved = projects.createInstance(source, document().path);
			if (worldPosition) {
				const local = parent.worldMatrix().inverse().mul(Matrix.translate(worldPosition));
				saved.root.position = new Vector3(local._41, local._42, local._43);
			}
			this.attachInstance(parent, index, saved.root, saved.resources);
			this.refreshReferences();
			return true;
		} catch (error) {
			reportSceneError(error, path);
			setDocumentError(errorMessage(error));
			return false;
		}
	}

	instance(node: Node) {
		const { resources } = document();
		const id = resources.documentIds.get(node.id());
		return id && resources.instanceRoots.get(id);
	}

	rebuildPrefabs(action?: PrefabAction) {
		const current = editDocument();
		if (runtimeDocument() || !current.resources.links.length) return;
		try {
			if (!action && !projects.prefabsChanged(current.resources)) return;
			const rebuilt = projects.rebuildDocument(current, action);
			const selected = selection();
			const uid = selected && current.resources.documentIds.get(selected.id());
			const modified = dirty() || !!action;
			batch(() => {
				this.showDocument({ ...current, ...rebuilt }, true);
				setDirty(modified);
				if (!uid) return;
				const nodes = [rebuilt.root];
				for (const node of nodes) {
					if (rebuilt.resources.documentIds.get(node.id()) === uid) return select(node);
					for (let i = 0; i < node.childCount(); i++) {
						const child = node.child(i);
						if (child?.editorVisible()) nodes.push(child);
					}
				}
			});
		} catch (error) {
			reportSceneError(error);
			setDocumentError(errorMessage(error));
		}
	}

	refreshReferences() {
		if (!hasProject()) return;
		const current = document();
		setResourceIssues(projects.applySceneReferences(current.root, current.resources));
		inspected()?.resources.emit();
	}

	resourceEdited() {
		markDirty();
		this.refreshReferences();
	}

	returnToProjects() {
		beforeLeaving(() => {
			const error = projects.closeProject();
			if (error) reportSceneError(error);
			else {
				this.showDocument(createDocument("scene"));
				updateProject();
				leaveEditor();
			}
		});
	}

	// Keep the original graph, resource bindings and editor camera alive across game scene changes.
	showRuntime(viewport: Viewport, next: Document) {
		const main = app.mainViewport()!;
		const lens = this.lens!;
		if (!this.restoreEditView) {
			const { center, yaw, pitch, distance } = this;
			const { fov, nearClip, farClip, cullingMask } = lens;
			const eye = this.cameraNode!.local();
			const selected = selectedNodes(), issues = resourceIssues();
			this.restoreEditView = () => {
				main.shareScene(this.editView);
				main.sceneRoot()!.addChild(this.helpers);
				Object.assign(this, { center, yaw, pitch, distance });
				Object.assign(lens, { fov, nearClip, farClip, cullingMask });
				this.cameraNode!.setLocal(eye);
				setRuntimeDocument(undefined);
				setResourceIssues(issues);
				selectNodes(selected);
			};
		}
		main.shareScene(viewport);
		main.sceneRoot()!.addChild(this.helpers);
		setRuntimeDocument(next);
		setResourceIssues(next.issues ?? []);
		setBrushPreview(undefined);
		this.resetView();
		select(next.root);
	}

	restoreDocument() {
		this.restoreEditView?.();
		this.restoreEditView = undefined;
		setBrushPreview(undefined);
	}

	private showDocument(next: Document, keepView = false) {
		this.editView.setRenderSettings(next.resources.environment?.settings);
		if (document() !== next) document().root.removeFromParent();
		const scene = app.mainViewport()?.sceneRoot();
		if (scene && !scene.contains(next.root)) scene.addChild(next.root);
		this.gizmos?.clear();
		batch(() => {
			terrainTools.reset();
			setBrushPreview(undefined);
			setDocumentError("");
			setDirty(false);
			setDocument(next);
			setResourceIssues(next.issues ?? []);
			if (!keepView) this.resetView();
			select(next.root);
		});
	}

	private canEdit(node: Node) {
		return document().root.contains(node);
	}

	canMove(item: SceneTreeItem) {
		const { resources } = document();
		const id = resources.documentIds.get(item.value.id());
		const owner = resources.owner(item.value);
		return this.canDelete(item) && (!owner || owner.instance.id === id);
	}

	canDelete(item: SceneTreeItem) {
		return Boolean(item.parent && this.canEdit(item.value));
	}

	addNode(parent: Node) {
		if (!this.canEdit(parent)) return;
		const node = new Node();
		node.setName(t(text.defaultNodeName));
		parent.addChild(node);
		batch(() => { select(node); markDirty(); });
	}

	addComponent(item: SceneTreeItem, constructor: new () => Component) {
		if (!this.canEdit(item.value)) return;
		const type = constructor.name;
		const extension = sceneComponentExtensions().get(type);
		if (extension?.single) {
			for (let i = 0; i < item.value.componentCount(); i++)
				if (item.value.componentType(i) === type) return;
		}
		const component = item.value.createComponent(constructor);
		if (!component) return;
		extension?.added?.(item.value, component);
		batch(() => { select(item.value); markDirty(); });
	}

	addScriptComponent(item: SceneTreeItem, script: AssetReference) {
		if (!this.canEdit(item.value)) return;
		const entry = projects.scriptAsset(script);
		const info = entry?.imported;
		if (!entry || info?.kind !== "script" || !info.component) return;
		document().resources.addScript(item.value, { script, values: {} });
		batch(() => {
			select(item.value);
			inspected()?.scripts.emit();
			markDirty();
		});
	}

	initializeTerrain(node: Node, terrain: Component) {
		if (!this.canEdit(node)) return false;
		const loaded = terrainTools.load(terrain);
		if (loaded) { markDirty(); this.focusTerrain(node, terrain); }
		return loaded;
	}

	focusSelection() {
		const nodes = selectedNodes();
		if (nodes.length === 1) this.focusNode(nodes[0]);
		else if (nodes.length > 1 && this.lens) {
			const bounds = modelBounds(nodes, true);
			this.frameBounds(bounds.center, bounds.radius);
		}
	}

	focusNode(node: Node) {
		if (!this.lens || !document().root.contains(node)) return;
		const terrain = terrainTools.find(node);
		if (terrain && terrainTools.editable(terrain)) {
			this.focusScene();
			return this.focusTerrain(node, terrain);
		}
		const { center, radius } = modelBounds(node, true);
		this.frameBounds(radius ? center : node.worldMatrix().transformPoint(new Vector3()), radius);
	}

	private focusScene() {
		activateDockTab("editor-scene");
		focusDockContent("editor-scene");
		setBrushPreview(undefined);
	}

	private frameBounds(center: Vector3, radius: number) {
		if (!this.lens) return;
		this.focusScene();
		this.center = center;
		if (radius > 0) {
			const rect = globalThis.__nb3dUI.document.getElementById(viewportId)?.getBoundingClientRect();
			const aspect = rect && rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
			// Fit the bounding sphere inside the narrower axis with a little space around it.
			const halfAngle = Math.atan(Math.tan(this.lens.fov / 2) * Math.min(1, aspect));
			this.distance = Math.max(radius + this.lens.nearClip, 1.1 * radius / Math.sin(halfAngle));
		} else {
			this.distance = Math.max(5, this.lens.nearClip * 2);
		}
		this.lens.farClip = Math.max(this.lens.farClip, this.distance * 2);
		this.aim();
	}

	focusTerrain(node: Node, terrain: Component) {
		const focus = terrainTools.focus(node, terrain);
		if (!focus) return;
		this.center = focus.center;
		this.yaw = Math.PI / 4;
		this.pitch = 0.65;
		this.distance = focus.distance;
		if (terrainTools.placement?.active() && this.lens) {
			const rect = globalThis.__nb3dUI.document.getElementById(viewportId)?.getBoundingClientRect();
			const aspect = rect && rect.height > 0 ? rect.width / rect.height : 1;
			this.yaw = Math.PI;
			this.pitch = 1.25;
			this.distance = focus.distance / (Math.tan(this.lens.fov / 2) * Math.max(0.1, Math.min(1, aspect)));
		}
		if (this.lens) this.lens.farClip = Math.max(this.lens.farClip, this.distance * 2);
		this.aim();
	}

	brushing() {
		inspected()?.transform.track();
		const terrain = selectedTerrain();
		if (terrainTools.placement?.active() && (runtimeDocument() || !this.helpersVisible())) return;
		return terrainTools.brush.mode() !== "view" && terrain && terrainTools.editable(terrain) ? terrain : undefined;
	}

	private helpersVisible() {
		return Boolean(this.lens && (this.lens.cullingMask & (1 << editorLayer)));
	}

	transformGizmo(width: number, height: number) {
		if (!this.helpersVisible()) return;
		const node = selection();
		if (!node || !this.cameraNode || !this.lens || width <= 0 || height <= 0 || transformTool() === "view") return;
		const camera = new ViewportCamera(this.cameraNode.worldMatrix(), this.lens.fov, this.lens.nearClip,
			this.lens.farClip, width, height);
		return new TransformGizmo(node, camera, transformTool());
	}

	terrainHit(terrain: Component, nx: number, ny: number, aspect: number) {
		if (!this.cameraNode || !this.lens) return;
		const world = this.cameraNode.worldMatrix();
		const eye = new Vector3(world._41, world._42, world._43);
		const vertical = Math.tan(this.lens.fov * 0.5);
		const point = world.transformPoint(new Vector3(nx * aspect * vertical, ny * vertical, 1));
		const direction = new Vector3(point.x - eye.x, point.y - eye.y, point.z - eye.z);
		const placement = terrainTools.placement;
		return placement?.active() ? placement.hit(terrain, eye, direction) : terrainTools.hit(terrain, eye, direction);
	}

	deleteNode(item: SceneTreeItem) {
		const parent = item.parent;
		if (!parent || !this.canDelete(item)) return;
		const node = item.value;
		node.removeFromParent();
		this.refreshReferences();
		batch(() => {
			select(parent);
			markDirty();
		});
	}

	moveNode(source: SceneTreeItem, parent: Node, index: number) {
		const node = source.value;
		if (!this.canMove(source) || !this.canEdit(parent) || !node.moveTo(parent, index)) return false;
		batch(() => { select(node); markDirty(); });
		return true;
	}

	private attachInstance(parent: Node, index: number, root: Node, resources: SceneReferences) {
		parent.addChild(root);
		if (index < parent.childCount() - 1) root.moveTo(parent, index);
		document().resources.absorb(resources);
		batch(() => { select(root); markDirty(); });
	}

	private attachImportedModel(parent: Node, entry: DraggedAsset, index: number, local: (root: Node) => Matrix) {
		const item = modelDropItem(entry);
		if (!item || !entry.subassets) return false;
		try {
			const instance: Pick<Document, "root" | "resources" | "issues"> = item.kind === "prefab"
				? projects.createInstance(subassetReference(item), document().path)
				: instantiateMeshPart(item);
			const { root, resources } = instance;
			const issues = instance.issues ?? projects.applySceneReferences(root, resources);
			if (issues.length) throw new Error(issues[0].message);
			root.setLocal(local(root));
			this.attachInstance(parent, index, root, resources);
			return true;
		} catch (error) {
			reportSceneError(error, entry.path);
			return false;
		}
	}

	canDropAsset(entry: DraggedAsset, parent: Node) {
		return this.canEdit(parent) && (documentKind(entry.path) === "prefab"
			? !runtimeDocument() && entry.path !== document().path : !!modelDropItem(entry));
	}

	dropAsset(entry: DraggedAsset, parent: Node, index: number, worldPosition?: Vector3) {
		const current = projects.assetEntry(assetReference(entry));
		if (!current || !this.canEdit(parent)) return false;
		if (documentKind(current.path) === "prefab") return this.instantiatePrefab(current.path, parent, index, worldPosition);
		const item = entry.subasset && current.subassets?.find(child => child.guid === entry.subasset?.guid);
		if (entry.subasset && !item) return false;
		return this.attachImportedModel(parent, { ...current, subasset: item }, index, () => worldPosition
			? parent.worldMatrix().inverse().mul(Matrix.translate(worldPosition)) : Matrix.identity());
	}

	modelDropPoint(nx: number, ny: number, aspect: number) {
		if (!this.cameraNode || !this.lens) return this.center;
		const world = this.cameraNode.worldMatrix();
		const eye = new Vector3(world._41, world._42, world._43);
		const vertical = Math.tan(this.lens.fov * 0.5);
		const target = world.transformPoint(new Vector3(nx * aspect * vertical, ny * vertical, 1));
		const direction = new Vector3(target.x - eye.x, target.y - eye.y, target.z - eye.z);
		const distance = -eye.y / direction.y;
		const depth = Number.isFinite(distance) && distance > 0 && distance < this.lens.farClip ? distance : this.distance;
		return new Vector3(eye.x + direction.x * depth, eye.y + direction.y * depth, eye.z + direction.z * depth);
	}

	addModel(parent: Node, path: string, name: string) {
		if (!this.canEdit(parent)) return false;
		const entry = projects.assetEntryAtPath(path);
		if (entry?.imported?.kind === "model" && entry.artifact) {
			return this.attachImportedModel(parent, entry, parent.childCount(), root => {
				root.setName(name);
				const { center, extent } = modelBounds(root);
				const scale = extent > 0 ? 1 / extent : 1;
				return parent.worldMatrix().inverse().mul(Matrix.translate(this.center))
					.mul(Matrix.scale(new Vector3(scale, scale, scale)))
					.mul(Matrix.translate(new Vector3(-center.x, -center.y, -center.z)));
			});
		}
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
		const drawable = new StaticMeshRenderer();
		drawable.setMesh(mesh);
		const shared = projects.loadMaterial(standardMaterial).value;
		if (!shared) return false;
		const slots = Array<typeof standardMaterial>(mesh.subMeshCount()).fill(standardMaterial);
		slots.forEach((_, slot) => drawable.setMaterial(slot, shared));
		document().resources.setAsset(node, 0, "materials", slots);
		node.addComponent(drawable);
		parent.addChild(node);
		batch(() => { select(node); markDirty(); });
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
			// Keep the authored eye, but orbit around the visible ground when looking down.
			const ground = -world._42 / y;
			const limit = authored.camera.farClip * 0.8;
			this.distance = y < -0.05 && ground > authored.camera.nearClip && ground < limit ? ground : Math.min(10, limit);
			this.yaw = Math.atan2(-x, -z);
			this.pitch = Math.asin(-y);
			this.center = new Vector3(world._41 + x * this.distance, world._42 + y * this.distance, world._43 + z * this.distance);
			this.cameraNode?.setLocal(world);
			return;
		}
		this.yaw = Math.PI / 4;
		this.pitch = 0.65;
		this.center = new Vector3();
		this.distance = 10;
		this.aim();
	}

	get freelookActive() { return this.lastFlight !== undefined; }

	setFreelook(active: boolean) {
		this.lastFlight = active ? performance.now() : undefined;
	}

	private fly(previous: number) {
		const now = performance.now();
		this.lastFlight = now;
		const input = app.mainViewport()?.getInput();
		if (!input?.hasFocus() || !this.cameraNode) return;
		const axis = (positive: KeyCode, negative: KeyCode) => Number(input.isKeyDown(positive)) - Number(input.isKeyDown(negative));
		const x = axis(KeyCode.D, KeyCode.A), y = axis(KeyCode.E, KeyCode.Q), z = axis(KeyCode.W, KeyCode.S);
		if (!x && !y && !z) return;
		const speed = this.flightSpeed * (input.isKeyDown(KeyCode.LeftShift) || input.isKeyDown(KeyCode.RightShift) ? 4 : 1);
		const step = speed * Math.min((now - previous) / 1000, 0.05) / Math.hypot(x, y, z);
		const m = this.cameraNode.worldMatrix(), c = this.center;
		this.center = new Vector3(c.x + step * (x * m._11 + z * m._31),
			c.y + step * (x * m._12 + y + z * m._32), c.z + step * (x * m._13 + z * m._33));
		this.aim();
	}

	orbit(dx: number, dy: number) {
		const sensitivity = Math.PI / 720;
		this.yaw += dx * sensitivity;
		this.pitch = Math.max(-1.57, Math.min(1.57, this.pitch + dy * sensitivity));
		if (this.lastFlight !== undefined && this.cameraNode) {
			// Rotate the focus around the eye in freelook, keeping the eye fixed.
			const eye = this.cameraNode.position;
			const r = this.distance * Math.cos(this.pitch);
			this.center = new Vector3(eye.x - r * Math.sin(this.yaw), eye.y - this.distance * Math.sin(this.pitch),
				eye.z - r * Math.cos(this.yaw));
		}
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
		if (this.lastFlight !== undefined) {
			this.flightSpeed = Math.max(0.05, Math.min(1000, this.flightSpeed * Math.exp(-delta * 0.004)));
			return;
		}
		const limit = (this.lens?.farClip ?? 1000) * 0.8;
		const minimum = Math.max(0.01, (this.lens?.nearClip ?? 0.1) * 1.1);
		this.distance = Math.max(minimum, Math.min(limit, this.distance * Math.exp(delta * 0.004)));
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
export const prefabFiles = () => assets().filter(entry => !entry.directory && documentKind(entry.path) === "prefab");
export function hasPrefabs() { return prefabFiles().length > 0; }
export function canInstantiatePrefab() { return !runtimeDocument() && hasPrefabs(); }
export function canCloseEditor(assetDialogOpen: boolean) {
	cancelPointerDrag();
	if (exitRequested()) return true;
	if (confirmChange() || saveRequest() || assetDialogOpen) return false;
	globalThis.__nb3dUI.document.getElementById("editor-menu-file")?.focus();
	if (!dirty()) return true;
	dismissActiveOverlay();
	beforeLeaving(() => setExitRequested(true));
	return false;
}

export { dirty, document, exitRequested, resourceIssues, setBrushPreview };
