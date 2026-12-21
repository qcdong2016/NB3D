import { createEffect, createMemo, onCleanup, onMount, Show } from "solid-js";
import { t } from "../../../editor_app/editor/i18n";
import { text } from "../../../editor_app/editor/text";
import { assets } from "../../../editor_app/editor/project/state";
import { projects } from "../../../editor_app/editor/project/store";
import type { Element, PointerEvent } from "../../../editor_app/editor/runtime/vibe-ui";
import { cancelPointerDrag, startPointerDrag } from "../../../editor_app/editor/ui/drag";
import type { AssetEntry } from "../../../editor_app/editor/assets/database";
import { modelSubassetName, type IndexedModelSubasset } from "./model-info";
import { PreviewLayout } from "../../../editor_app/editor/assets/preview-layout";
import { assetReference, subassetReference } from "../../../editor_app/editor/assets/reference";
import { ModelSubassetDetails } from "./subasset-preview";

function MaterialSphere(props: { material: StandardMaterial }) {
	const viewport = new Viewport();
	const scene = viewport.sceneRoot();
	const sphere = projects.importedMesh("Internal/Models/sphere.obj");
	if (!scene || !sphere) return <span class="editor-error" role="alert">{t(text.materialPreviewUnavailable)}</span>;
	const floor = sphere.bounds().min().y;
	const radius = -floor;

	const cameraNode = new Node();
	const camera = new Camera();
	camera.fov = Math.PI / 6;
	cameraNode.addComponent(camera);
	scene.addChild(cameraNode);
	viewport.setCamera(camera);
	createEffect(() => viewport.setUpdateOnDemand(!props.material.getShader()));

	// The grid and lighting stay fixed while the material turns with the sphere.
	const key = new Node();
	key.lookAt(new Vector3(-3, 4, -2), new Vector3());
	const sunlight = new DirectionalLight();
	sunlight.illuminance = 0.84;
	const ambient = new AmbientLight();
	ambient.brightness = 0.16;
	key.addComponent(sunlight);
	key.addComponent(ambient);
	scene.addChild(key);

	const ground = new Node();
	const grid = new DebugRenderer();
	ground.addComponent(grid);
	scene.addChild(ground);
	grid.setPersistent(true);
	const extent = 8 * radius;
	const minor = new Color(0.22, 0.22, 0.25);
	const major = new Color(0.31, 0.31, 0.35);
	for (let i = -16; i <= 16; i++) {
		const offset = i * radius / 2;
		const color = i % 4 === 0 ? major : minor;
		grid.addLine(new Vector3(-extent, floor, offset), new Vector3(extent, floor, offset), color);
		grid.addLine(new Vector3(offset, floor, -extent), new Vector3(offset, floor, extent), color);
	}
	const model = new Node();
	const drawable = new StaticMeshRenderer();
	drawable.setMesh(sphere);
	model.addComponent(drawable);
	scene.addChild(model);
	createEffect(() => {
		drawable.setMaterial(0, props.material);
		viewport.requestUpdate();
	});

	let surface!: Element;
	let yaw = 0, pitch = 0, zoom = 1;
	function update() {
		const { width, height } = surface.getBoundingClientRect();
		const aspect = width > 0 && height > 0 ? Math.min(1, width / height) : 1;
		const halfAngle = Math.atan(Math.tan(camera.fov / 2) * aspect * 0.76 * zoom);
		const distance = radius / Math.sin(halfAngle);
		const elevation = Math.PI / 9;
		const centerY = -0.14 * radius;
		cameraNode.lookAt(new Vector3(0, centerY + distance * Math.sin(elevation), -distance * Math.cos(elevation)),
			new Vector3(0, centerY, 0));
		model.setLocal(Matrix.rotateX(pitch).mul(Matrix.rotateY(yaw)));
		viewport.requestUpdate();
	}

	function reset() {
		yaw = pitch = 0;
		zoom = 1;
		update();
	}

	function rotate(event: PointerEvent) {
		const startYaw = yaw, startPitch = pitch;
		startPointerDrag(event, surface, {
			move: pointer => {
				yaw = startYaw - (pointer.clientX - event.clientX) * 0.01;
				pitch = startPitch - (pointer.clientY - event.clientY) * 0.01;
				update();
			},
		});
	}

	onMount(() => {
		surface.setViewport(viewport);
		update();
		onCleanup(() => {
			cancelPointerDrag(surface);
			surface.setViewport();
		});
	});

	return <>
		<div class="material-preview-surface" aria-label={t(text.materialPreview)}
			ref={(element: Element) => { surface = element; }}
			onPointerDown={rotate} onDblClick={reset}
			onWheel={event => {
				zoom = Math.max(0.4, Math.min(4, zoom * Math.exp(-event.deltaY * 0.004)));
				update();
				event.preventDefault();
			}} />
		<span class="editor-hint mesh-preview-hint">{t(text.materialPreviewControls)}</span>
	</>;
}

export function MaterialPreview(props: { entry: AssetEntry; item?: IndexedModelSubasset }) {
	const item = props.item;
	const reference = item ? subassetReference(item) : assetReference(props.entry);
	const result = createMemo(() => {
		// A texture can be reimported without changing the material's own GUID.
		assets();
		return projects.loadMaterial(reference);
	});
	return <div class="mesh-asset-preview">
		<Show when={result().value}>{material => <MaterialSphere material={material()} />}</Show>
		<Show when={result().error}>{error => <span class="editor-error" role="alert">{error()}</span>}</Show>
		<PreviewLayout entry={props.entry} guid={item?.guid} title={item && modelSubassetName(item)}
			type={item ? t(text.modelMaterialType) : t(text.material)}>
			{item && <ModelSubassetDetails item={item} />}
		</PreviewLayout>
	</div>;
}
