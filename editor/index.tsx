import { batch, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { FileTree, OpenSceneDialog } from "./file-tree";
import { Inspector } from "./inspector";
import { applyTerrainBrush, loadDefaultTerrain, resetTerrainTools, TerrainInspector, terrainBrush, terrainBrushHint } from "./terrain";
import { drawSelectedGizmos } from "./gizmos";
import type { Element, PointerEvent } from "./vibe-ui";
import { mountEditorDock } from "./layout";
import { FloatingWindow } from "./ui/floating-window";
import { MenuBar, MenuOverlay } from "./menu";
import { TreeView, type TreeDropPlacement, type TreeItem } from "./tree-view";
export { default as editorStyles } from "./editor.uss?raw";
export { EditorOverlayHost } from "./menu";

const viewportId = "editor-viewport";
const [root, setRoot] = createSignal<Node>();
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
	private content?: Node;
	private edits = new Map<number, Node>();
	private center = new Vector3();
	private yaw = 0;
	private pitch = 0;
	private distance = 0;

	start() {
		app.setSceneViewport(viewportId);
		const scene = app.sceneRoot();
		if (!scene) return;
		const camera = this.cameraNode = new Node();
		camera.setName("编辑器相机");
		const lens = this.lens = new Camera();
		lens.farClip = 1000;
		camera.addComponent(lens);
		scene.addChild(camera);
		app.setSceneCamera(lens);
		this.resetView();
		setRoot(scene);
	}

	stop() {
		app.setSceneViewport("");
		this.clearContent();
		this.cameraNode?.removeFromParent();
		this.cameraNode = undefined;
		app.setSceneCamera(undefined);
		this.lens = undefined;
		this.gizmos?.clear();
		this.gizmos = undefined;
		setSceneError("");
		resetTerrainTools();
		setBrushPreview(undefined);
		batch(() => { select(undefined); setRoot(undefined); });
	}

	prepare(width: number, height: number) {
		this.gizmos?.clear();
		const node = selection()?.value;
		const preview = brushPreview();
		const brushPoint = terrainBrush.mode() !== "view" && preview?.terrain === selectedTerrain() ? preview?.point : undefined;
		if (!(width > 0 && height > 0) || !node || !this.cameraNode || !this.lens || (!showGizmos() && !brushPoint)) return;
		const gizmos = this.gizmos ??= app.sceneGizmos();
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

	openScene(path: string) {
		const content = app.loadScene(path);
		if (!content) return false;
		this.clearContent();
		this.content = content;
		this.resetView();
		batch(() => { select(undefined); setRoot(app.sceneRoot()); });
		return true;
	}

	private clearContent() {
		resetTerrainTools();
		setBrushPreview(undefined);
		this.content?.removeFromParent();
		this.content = undefined;
		for (const node of this.edits.values()) node.removeFromParent();
		this.edits.clear();
	}

	isEditorCamera(node: Node) {
		return this.cameraNode?.id() === node.id();
	}

	canMoveOrDelete(item: SceneTreeItem) {
		return Boolean(item.parent && (!this.cameraNode || !item.value.contains(this.cameraNode)));
	}

	addNode(parent: Node) {
		const index = parent.childCount();
		const node = new Node();
		node.setName("新节点");
		parent.addChild(node);
		this.edits.set(node.id(), node);
		batch(() => { select(sceneItem(node, parent, index)); refreshHierarchy(); });
	}

	addComponent(item: SceneTreeItem, constructor: new () => Component) {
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
		const loaded = loadDefaultTerrain(terrain);
		if (loaded) this.focusTerrain(node, terrain);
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
		if (this.content && node.contains(this.content)) this.content = undefined;
		for (const [id, added] of this.edits) {
			if (node.contains(added)) this.edits.delete(id);
		}
		node.removeFromParent();
		batch(() => {
			select({ key: nodeKey(parent), value: parent, label: parent.name() });
			refreshHierarchy();
		});
	}

	moveNode(source: SceneTreeItem, parent: Node, index: number) {
		const node = source.value;
		if (!node.moveTo(parent, index)) return false;
		if (source.parent?.id() !== parent.id()) this.edits.set(node.id(), node);
		batch(() => { select({ ...source, parent }); refreshHierarchy(); });
		return true;
	}

	addPrimitive(name: string) {
		const scene = app.sceneRoot();
		const mesh = ResourceCache.load(Mesh, "builtin:" + name);
		if (!scene || !mesh) return false;
		const node = new Node();
		node.setName(name);
		const local = node.local();
		local._41 = this.center.x;
		local._42 = this.center.y + (name === "plane" ? 0 : 0.5);
		local._43 = this.center.z;
		node.setLocal(local);
		const drawable = new InstancedMeshDrawable();
		drawable.setMesh(mesh);
		node.addComponent(drawable);
		scene.addChild(node);
		this.edits.set(node.id(), node);
		batch(() => { select(undefined); refreshHierarchy(); });
		return true;
	}

	resetView() {
		const node = selection()?.value, terrain = selectedTerrain();
		if (node && terrain?.patchCount()) {
			this.focusTerrain(node, terrain);
			return;
		}
		const authored = this.content && findCamera(this.content);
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

const [nameRevision, bumpNames] = createSignal(0);

function treeIcon(node: Node, isRoot: boolean) {
	if (isRoot) return { glyph: "▦", kind: "scene" };
	for (let i = 0; i < node.componentCount(); i++) {
		const type = node.componentType(i);
		if (type === "Camera") return { glyph: "▣", kind: "camera" };
		if (type.endsWith("Light")) return { glyph: "✦", kind: "light" };
		if (type.includes("MeshDrawable")) return { glyph: "◇", kind: "mesh" };
	}
	return { glyph: "•", kind: "node" };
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

const componentNames = ["Camera", "InstancedMeshDrawable", "SkinMeshDrawable", "AnimationPlayer",
	"AmbientLight", "DirectionalLight", "PointLight", "SpotLight", "Terrain", "DebugRenderer"];

function SceneTree(props: { node: Node }) {
	const items = createMemo(() => { hierarchyRevision(); return [sceneItem(props.node)]; });
	const [expandRequest, setExpandRequest] = createSignal<{ key: string }>();
	const [context, setContext] = createSignal<{ item: SceneTreeItem; x: number; y: number }>();
	const [addingComponent, setAddingComponent] = createSignal(false);
	const close = () => { setContext(undefined); setAddingComponent(false); };
	const components = componentNames.flatMap(name => {
		const ctor = (globalThis as unknown as Record<string, new () => Component>)[name];
		return typeof ctor === "function" ? [{ name, ctor }] : [];
	});
	const canDrop = (source: TreeItem<Node>, target: TreeItem<Node>, placement: TreeDropPlacement) => {
		const slot = dropSlot(target as SceneTreeItem, placement);
		return !!slot && source.key !== target.key && !editor.isEditorCamera(slot.parent) &&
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
				canDrop,
				drop: (source, target, placement) => {
					const slot = dropSlot(target as SceneTreeItem, placement);
					return !!slot && canDrop(source, target, placement) &&
						editor.moveNode(source as SceneTreeItem, slot.parent, slot.index);
				},
			}}
			renderIcon={entry => {
				const icon = treeIcon(entry.value, !(entry as SceneTreeItem).parent);
				return <span class={`editor-tree-icon editor-node-icon editor-node-icon-${icon.kind}`}
					aria-hidden="true">{icon.glyph}</span>;
			}} />
		<Show when={context()} keyed fallback={<div />}>{menu => {
			const frame = globalThis.__vibeUI.document.body.getBoundingClientRect();
			const height = () => Math.min(frame.height, (addingComponent() ? components.length + 1 : 3) * 28 + 10);
			return (
				<MenuOverlay dismiss={close} initialFocus={editor.isEditorCamera(menu.item.value)
					? "editor-node-add-component" : "editor-node-add"}>
					<div id="editor-node-menu" class="menu-popup editor-node-menu" role="menu"
						style={{ left: Math.max(0, Math.min(menu.x, frame.width - 208)) + "px",
							top: Math.max(0, Math.min(menu.y, frame.height - height())) + "px",
							"max-height": height() + "px" }}>
						<Show when={addingComponent()} fallback={<>
							<button id="editor-node-add" class="menu-item" role="menuitem"
								disabled={editor.isEditorCamera(menu.item.value)} onClick={() => {
									editor.addNode(menu.item.value);
									setExpandRequest({ key: menu.item.key });
									close();
								}}>添加子节点</button>
							<button id="editor-node-add-component" class="menu-item" role="menuitem"
								disabled={!components.length} onClick={() => setAddingComponent(true)}>添加组件…</button>
							<button id="editor-node-delete" class="menu-item" role="menuitem"
								disabled={!editor.canMoveOrDelete(menu.item)} onClick={() => { editor.deleteNode(menu.item); close(); }}>删除节点</button>
						</>}>
							<button class="menu-item" onClick={() => setAddingComponent(false)}>‹ 添加组件</button>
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

function SceneViewport() {
	let viewport!: Element;
	let drag: { id: number; x: number; y: number; terrain?: Terrain; last?: Vector3 } | undefined;
	const brushTerrain = () => {
		transformRevision();
		const terrain = selectedTerrain();
		return terrainBrush.mode() !== "view" && terrain?.brushEditable() ? terrain : undefined;
	};
	const endDrag = () => { drag = undefined; };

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
			applyTerrainBrush(terrain, point.x, point.z);
			drag.last = point;
			return;
		}
		const dx = point.x - last.x, dz = point.z - last.z;
		const step = Math.max(0.2, terrainBrush.radius() * 0.25);
		const count = Math.min(32, Math.floor(Math.hypot(dx, dz) / step));
		if (count < 1) return;
		for (let i = 1; i <= count; i++)
			applyTerrainBrush(terrain, last.x + dx * i / count, last.z + dz * i / count);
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
			setBrushPreview(undefined);
		});
	});

	return (
		<>
			<div class="row editor-toolbar">
				<button onClick={() => editor.resetView()}>重置视角</button>
				<button id="editor-gizmos" class={showGizmos() ? "on" : ""}
					aria-pressed={showGizmos() ? "true" : "false"} onClick={() => setShowGizmos(!showGizmos())}>Gizmos</button>
				<For each={["cube", "sphere", "plane"]}>{name =>
					<button onClick={() => setSceneError(editor.addPrimitive(name) ? "" : "无法创建 " + name)}>+ {name}</button>
				}</For>
			</div>
			<Show when={sceneError()}><span class="editor-error">{sceneError()}</span></Show>
			<Show when={brushTerrain()} fallback={<div />}>
				<span class="editor-hint">{terrainBrushHint}</span>
			</Show>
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
		</>
	);
}

export function EditorView() {
	const [pickingScene, setPickingScene] = createSignal(false);
	const menus = [{ id: "editor-menu-file", label: "File", items: [{
		id: "editor-menu-open-scene", label: "打开场景…", icon: "↗", run: () => setPickingScene(true),
	}] }];
	onMount(() => onCleanup(mountEditorDock()));
	return (
		<div class="editor-workspace">
			<MenuBar menus={menus} />
			<div id="dock-area" class="stage editor-stage">
				<FloatingWindow id="editor-hierarchy" title="节点树" dockOnly>
					<Show when={root()} keyed>{node => <SceneTree node={node} />}</Show>
				</FloatingWindow>
				<FloatingWindow id="editor-inspector" title="检查器" dockOnly>
					<Show when={selection()} keyed fallback={<span class="editor-hint">选择场景节点</span>}>
						{item => <Inspector node={item.value} onRename={() => bumpNames(value => value + 1)}
							onTransform={() => { setTransformRevision(value => value + 1); setBrushPreview(undefined); }}
							terrain={terrain => <TerrainInspector node={item.value} terrain={terrain}
								transformRevision={transformRevision()}
								focus={() => editor.focusTerrain(item.value, terrain)}
								initialize={() => editor.initializeTerrain(item.value, terrain)} />} />}
					</Show>
				</FloatingWindow>
				<FloatingWindow id="editor-files" title="文件浏览器" dockOnly>
					<FileTree openScene={path => editor.openScene(path)} />
				</FloatingWindow>
				<FloatingWindow id="editor-scene" title="场景" dockOnly><SceneViewport /></FloatingWindow>
			</div>
			<div class="editor-dialog-slot">
				<Show when={pickingScene()}>
					<OpenSceneDialog openScene={path => editor.openScene(path)} close={() => {
						setPickingScene(false);
						globalThis.__vibeUI.document.getElementById("editor-menu-file")?.focus();
					}} />
				</Show>
			</div>
		</div>
	);
}
