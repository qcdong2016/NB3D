import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { t } from "../../../editor_app/editor/i18n";
import { text } from "../../../editor_app/editor/text";
import { projects } from "../../../editor_app/editor/project/store";
import type { Element, PointerEvent } from "../../../editor_app/editor/runtime/nb3d-ui";
import { cancelPointerDrag, startPointerDrag } from "../../../editor_app/editor/ui/drag";
import { Dropdown } from "../../../editor_app/editor/ui/dropdown";
import type { AssetEntry } from "../../../editor_app/editor/assets/database";

const halfTurn = Math.PI;
const quarterTurn = halfTurn / 2;
const angles = {
	meshViewPerspective: [0.65, 0.35],
	meshViewFront: [0, 0],
	meshViewBack: [halfTurn, 0],
	meshViewLeft: [-quarterTurn, 0],
	meshViewRight: [quarterTurn, 0],
	meshViewTop: [0, quarterTurn],
	meshViewBottom: [0, -quarterTurn],
} as const;

type View = keyof typeof angles | "meshViewFree";

function previewTransform(mesh: Mesh) {
	const bounds = mesh.bounds();
	if (!bounds.valid()) return Matrix.identity();
	const min = bounds.min(), max = bounds.max();
	const radius = 0.5 * Math.hypot(max.x - min.x, max.y - min.y, max.z - min.z);
	const scale = radius > 0 ? 1 / radius : 1;
	return Matrix.scale(new Vector3(scale, scale, scale)).mul(Matrix.translate(
		new Vector3(-(min.x + max.x) / 2, -(min.y + max.y) / 2, -(min.z + max.z) / 2)));
}

export function MeshViewport(props: { mesh: Mesh }) {
	const viewport = new Viewport();
	const scene = viewport.sceneRoot();
	if (!scene) return <span class="editor-error" role="alert">{t(text.meshPreviewUnavailable)}</span>;
	const cameraNode = new Node();
	const camera = new Camera();
	camera.nearClip = 0.02;
	camera.farClip = 80;
	cameraNode.addComponent(camera);
	scene.addChild(cameraNode);
	viewport.setCamera(camera);
	viewport.setUpdateOnDemand(true);

	const model = new Node();
	model.setLocal(previewTransform(props.mesh));
	const drawable = new StaticMeshRenderer();
	drawable.setMesh(props.mesh);
	const { value: material, error } = projects.loadMaterial("res://Internal/Materials/MeshPreview.material");
	if (!material || error) return <span class="editor-error" role="alert">{error || t(text.meshPreviewUnavailable)}</span>;
	for (let slot = 0; slot < props.mesh.subMeshCount(); slot++) drawable.setMaterial(slot, material);
	model.addComponent(drawable);
	scene.addChild(model);

	let surface!: Element;
	let center = new Vector3();
	let [yaw, pitch]: [number, number] = [...angles.meshViewPerspective];
	let distance = 3;
	const [view, setView] = createSignal<View>("meshViewPerspective");

	function aim() {
		const sinYaw = Math.sin(yaw), cosYaw = Math.cos(yaw);
		const sinPitch = Math.sin(pitch), cosPitch = Math.cos(pitch);
		const horizontal = distance * cosPitch;
		cameraNode.lookAt(new Vector3(center.x + horizontal * sinYaw, center.y + distance * sinPitch,
			center.z + horizontal * cosYaw), center, new Vector3(-sinYaw * sinPitch, cosPitch, -cosYaw * sinPitch));
		viewport.requestUpdate();
	}

	function selectView(value: View) {
		if (value === "meshViewFree") return;
		[yaw, pitch] = angles[value];
		setView(value);
		aim();
	}

	function reset() {
		const { width, height } = surface.getBoundingClientRect();
		const aspect = width > 0 && height > 0 ? Math.min(1, width / height) : 1;
		const limitingFov = Math.atan(Math.tan(camera.fov / 2) * aspect);
		center = new Vector3();
		distance = 1.12 / Math.sin(limitingFov);
		selectView("meshViewPerspective");
	}

	function drag(event: PointerEvent) {
		let x = event.clientX, y = event.clientY;
		const pan = event.ctrlKey;
		startPointerDrag(event, surface, {
			threshold: 0,
			move: pointer => {
				const dx = pointer.clientX - x, dy = pointer.clientY - y;
				if (!dx && !dy) return;
				x = pointer.clientX;
				y = pointer.clientY;
				if (pan) {
					const height = surface.getBoundingClientRect().height;
					if (height <= 0) return;
					const transform = cameraNode.local();
					const scale = distance * 2 * Math.tan(camera.fov / 2) / height;
					center = new Vector3(
						center.x + (-dx * transform._11 + dy * transform._21) * scale,
						center.y + (-dx * transform._12 + dy * transform._22) * scale,
						center.z + (-dx * transform._13 + dy * transform._23) * scale,
					);
				} else {
					yaw = (yaw - dx * 0.008) % (2 * halfTurn);
					pitch = Math.max(-quarterTurn, Math.min(quarterTurn, pitch + dy * 0.008));
					setView("meshViewFree");
				}
				aim();
			},
		});
	}

	onMount(() => {
		reset();
		surface.setViewport(viewport);
		onCleanup(() => {
			cancelPointerDrag(surface);
			surface.setViewport();
		});
	});

	const views = () => [
		...(Object.keys(angles) as (keyof typeof angles)[]).map(value => ({ value, label: t(text[value]) })),
		{ value: "meshViewFree" as const, label: t(text.meshViewFree), disabled: true },
	];

	return (
		<div class="mesh-preview">
			<div class="mesh-preview-toolbar" role="toolbar" aria-label={t(text.meshPreview)}>
				<Dropdown label={t(text.meshView)} value={view()} options={views()} onChange={selectView} />
				<button id="mesh-preview-frame" onClick={reset}>{t(text.meshFrame)}</button>
			</div>
			<div class="mesh-preview-surface" aria-label={t(text.meshPreview)}
				ref={(element: Element) => { surface = element; }}
				onPointerDown={drag}
				onWheel={event => {
					distance = Math.max(0.3, Math.min(48, distance * Math.exp(event.deltaY * 0.004)));
					aim();
					event.preventDefault();
				}} />
			<span class="editor-hint mesh-preview-hint">{t(text.meshPreviewControls)}</span>
		</div>
	);
}

export function MeshAssetPreview(props: { entry: AssetEntry }) {
	const artifact = () => props.entry.imported?.kind === "mesh" ? props.entry.artifact : undefined;
	return (
		<Show when={artifact()} keyed fallback={<Show when={!props.entry.error}>
			<span class="editor-hint">{t(text.meshPreviewUnavailable)}</span>
		</Show>}>
			{(_path) => <Show when={projects.importedMesh(props.entry.path)} keyed
				fallback={<span class="editor-error" role="alert">{t(text.meshPreviewUnavailable)}</span>}>
				{mesh => <MeshViewport mesh={mesh} />}
			</Show>}
		</Show>
	);
}
