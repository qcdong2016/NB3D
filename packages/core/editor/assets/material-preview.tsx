import { createEffect, createMemo, onCleanup, onMount, Show } from "solid-js";
import { t } from "../i18n";
import { assets } from "../project/state";
import { projects } from "../project/store";
import type { Element, PointerEvent } from "../runtime/vibe-ui";
import { cancelPointerDrag, startPointerDrag } from "../ui/drag";
import type { AssetEntry } from "./database";
import { modelSubassetName, type IndexedModelSubasset } from "./model-info";
import { PreviewLayout } from "./preview-layout";
import { assetReference, subassetReference } from "./reference";
import { ModelSubassetDetails } from "./subasset-preview";

function MaterialSphere(props: { material: StandardMaterial }) {
	const viewport = new Viewport();
	const scene = viewport.sceneRoot();
	const sphere = Mesh.createSphere();
	if (!scene || !sphere) return <span class="editor-error" role="alert">{t("materialPreviewUnavailable")}</span>;

	const cameraNode = new Node();
	const camera = new Camera();
	camera.fov = Math.PI / 6;
	cameraNode.addComponent(camera);
	scene.addChild(cameraNode);
	viewport.setCamera(camera);
	viewport.setUpdateOnDemand(true);

	// Keep the illumination fixed while the texture turns with the sphere.
	const key = new Node();
	key.lookAt(new Vector3(-3, 4, -5), new Vector3());
	key.addComponent(new DirectionalLight());
	scene.addChild(key);
	const model = new Node();
	const drawable = new InstancedMeshDrawable();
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
		const halfAngle = Math.atan(Math.tan(camera.fov / 2) * aspect * 0.87 * zoom);
		cameraNode.lookAt(new Vector3(0, 0, -1 / Math.sin(halfAngle)), new Vector3());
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
		<div class="material-preview-surface" aria-label={t("materialPreview")}
			ref={(element: Element) => { surface = element; }}
			onPointerDown={rotate} onDblClick={reset}
			onWheel={event => {
				zoom = Math.max(0.4, Math.min(4, zoom * Math.exp(-event.deltaY * 0.004)));
				update();
				event.preventDefault();
			}} />
		<span class="editor-hint mesh-preview-hint">{t("materialPreviewControls")}</span>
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
			type={item ? t("modelMaterialType") : t("material")}>
			{item && <ModelSubassetDetails item={item} />}
		</PreviewLayout>
	</div>;
}
