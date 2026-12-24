#include <SDL3/SDL_timer.h>
#include "Renderer.h"
#include "Scene.h"
#include "Camera.h"
#include "Bvh.h"
#include "LODGroup.h"
#include "SkinnedMeshRenderer.h"
#include "StandardMaterial.h"
#include "Profiler.h"
#include <algorithm>
#include <cmath>
#include <cglm/frustum.h>
#include <cglm/box.h>
#include <tracy/Tracy.hpp>

void RenderView::setFrustum(const Matrix& vp)
{
	glm_frustum_planes((vec4*)vp.v, frustum);
}

bool RenderView::sees(const AABB& box) const
{
	if (!box.valid())
		return true;
	vec3 b[2];
	glm_vec3_copy((float*)box.v[0], b[0]);
	glm_vec3_copy((float*)box.v[1], b[1]);
	return glm_aabb_frustum(b, (vec4*)frustum);
}

void RenderView::begin(SDL_GPUCommandBuffer* cmd, MeshPass pass)
{
	phase = pass;
	SDL_PushGPUFragmentUniformData(cmd, 1, &data, sizeof(data));
}

void RenderList::build(std::span<Drawable* const> visible, const Matrix& view, bool shadow)
{
	ZoneScopedN("Build surface lists");
	opaque.clear();
	transparent.clear();
	for (auto* d : visible)
	{
		float z = 0.f;
		if (!shadow)
		{
			const auto& world = d->getNode()->worldMatrix();
			z = view._13 * world._41 + view._23 * world._42 + view._33 * world._43 + view._43;
		}
		auto* mesh = dynamic_cast<MeshRenderer*>(d);
		if (!mesh)
		{
			RenderItem item{d, nullptr, nullptr, 0, z, false, false};
			if (d->hasPass(RenderPassKind::Opaque)) opaque.push_back(item);
			if (d->hasPass(RenderPassKind::Transparent)) transparent.push_back(item);
			continue;
		}
		for (bool secondary : {false, true})
		{
			auto* geometry = secondary ? mesh->transitionMesh() : mesh->renderMesh();
			if (!geometry) continue;
			for (int slot = 0; slot < geometry->subMeshCount(); ++slot)
			{
				bool blend = mesh->surfacePass(slot) == RenderPassKind::Transparent;
				if (blend && shadow) continue;
				auto* material = mesh->material(slot);
				auto* standard = dynamic_cast<StandardMaterial*>(material);
				bool cutout = standard && standard->alphaMode == AlphaMode::Mask;
				(blend ? transparent : opaque).push_back({d, geometry, material, slot, z, secondary, cutout});
			}
		}
	}
	std::sort(opaque.begin(), opaque.end(), [](const RenderItem& a, const RenderItem& b) {
		if (a.drawable->Order() != b.drawable->Order()) return a.drawable->Order() < b.drawable->Order();
		if (a.cutout != b.cutout) return !a.cutout;
		if (a.material != b.material) return std::less<const Material*>{}(a.material, b.material);
		if (a.mesh != b.mesh) return std::less<Mesh*>{}(a.mesh, b.mesh);
		if (a.slot != b.slot) return a.slot < b.slot;
		return a.depth < b.depth;
	});
	std::stable_sort(transparent.begin(), transparent.end(), [](const RenderItem& a, const RenderItem& b) {
		if (a.drawable->Order() != b.drawable->Order()) return a.drawable->Order() < b.drawable->Order();
		return a.depth > b.depth;
	});
}

void RenderList::drawTransparent(RenderView& view, SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& vp) const
{
	for (const auto& item : transparent)
		item.drawable->draw(view, cmd, pass, vp, RenderPassKind::Transparent, item);
}

bool Renderer::render(Scene& scene, SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd, SDL_GPUTexture* color,
	uint32_t w, uint32_t h, Camera& camera)
{
	auto& buffers = view.buffers;
	const auto& settings = *scene.renderSettings();
	auto& cache = PipelineCache::get();
	if (!camera.temporalAntiAliasing || !camera.allowPostProcessing) view.motion.clear();
	const auto& world = scene.world();
	const Matrix unjittered = camera.viewProj(w, h);
	const Matrix vp = buffers.post.jitter(unjittered);
	const Matrix v = camera.view();
	// Cull with a stable, one-pixel guard band so TAA does not rebuild static batches.
	Matrix guard = Matrix::identity();
	guard._11 = float(w) / (w + 2.f);
	guard._22 = float(h) / (h + 2.f);
	view.setFrustum(guard * unjittered);
	view.cullingMask = uint32_t(camera.cullingMask);
	view.eye = camera.position();
	view.time = float(SDL_GetTicks()) * 0.001f;
	view.sky = camera.getNode() ? camera.getNode()->getComponent<Skybox>() : nullptr;
	if (!view.sky && settings.skyboxEnabled) view.sky = settings.getSkybox();
	auto& data = view.data;
	data = {};
	data.viewX = {v._11, v._21, v._31, v._41};
	data.viewY = {v._12, v._22, v._32, v._42};
	data.viewZ = {v._13, v._23, v._33, v._43};
	data.screen = {1.f / w, 1.f / h, buffers.post.getHasOcclusion() ? 1.f : 0.f, settings.ssaoDirectLightingStrength};
	if (settings.fog)
	{
		const auto c = linearColor(settings.fogColor);
		data.fog.colorDensity = {c.r, c.g, c.b, std::max(0.f, settings.fogDensity)};
		data.fog.eyeStart = {view.eye, std::max(0.f, settings.fogStartDistance)};
		data.fog.modeEndHeightFar = {float(settings.fogMode), settings.fogEndDistance,
			std::max(0.f, settings.skyFogHeight), camera.farClip};
	}
	for (auto* component : world.preparation) component->prepareRender(view, device);
	for (auto* skin : world.skinned) skin->markMoved();
	world.tree->sync();
	if (!buffers.clusters.allocate(device)) return false;
	view.begin(cmd, MeshPass::Shadow);
	buffers.shadows.render(scene, view, device, cmd, camera);
	data.shadow = buffers.shadows.uniforms();
	if (!buffers.clusters.build(scene, view, camera, device, cmd)) return false;
	if (!buffers.post.filterEnvironment(scene, view, cache, cmd)) return false;
	{
		ZoneScopedN("Cull");
		world.tree->query(view.frustum, visible_);
		const float scale = 0.5f / std::tan(camera.fov * 0.5f);
		camera.m_lodCounts.fill(0);
		std::erase_if(visible_, [&](Drawable* d) {
			if (!view.includes(d->getNode())) return true;
			auto* mesh = dynamic_cast<MeshRenderer*>(d);
			if (mesh && mesh->getShadowCastingMode() == ShadowCastingMode::ShadowsOnly) return true;
			if (auto* group = dynamic_cast<LODGroup*>(mesh))
			{
				if (!group->selectLOD(view.eye, scale, &camera)) return true;
				++camera.m_lodCounts[group->currentLOD()];
			}
			return false;
		});
		NB3D_PROFILE_COUNTER(visible, visible_.size());
	}
	for (auto* component : world.preparation) component->prepareView(view, cmd, v);
	list_.build(visible_, v);
	instances_.prepare(view, device, cmd, list_.opaque);

	SDL_GPUColorTargetInfo ct{};
	SDL_GPUDepthStencilTargetInfo dt{};
	dt.texture = buffers.target.depth();
	dt.clear_depth = 1.f;
	dt.load_op = SDL_GPU_LOADOP_CLEAR;
	dt.stencil_load_op = SDL_GPU_LOADOP_DONT_CARE;
	dt.stencil_store_op = SDL_GPU_STOREOP_DONT_CARE;
	if (buffers.post.normals())
	{
		ZoneScopedN("Depth normals and SSAO");
		ct.texture = buffers.post.normals();
		ct.load_op = SDL_GPU_LOADOP_CLEAR;
		ct.store_op = SDL_GPU_STOREOP_STORE;
		dt.store_op = SDL_GPU_STOREOP_STORE;
		view.begin(cmd, MeshPass::DepthNormal);
		PipelineCache::TargetScope target(cache, SDL_GPU_TEXTUREFORMAT_R8G8B8A8_UNORM);
		auto* pass = SDL_BeginGPURenderPass(cmd, &ct, 1, &dt);
		if (!pass) return false;
		instances_.draw(view, cmd, pass, vp, list_.opaque);
		SDL_EndGPURenderPass(pass);
		if (buffers.post.getHasOcclusion() && !buffers.post.occlude(cache, cmd, dt.texture, camera, settings)) return false;
		dt.load_op = SDL_GPU_LOADOP_LOAD;
	}
	view.begin(cmd, MeshPass::Forward);
	ct.texture = color;
	const auto background = linearColor(camera.backgroundColor);
	ct.clear_color = {background.r, background.g, background.b, 1.f};
	ct.load_op = SDL_GPU_LOADOP_CLEAR;
	ct.store_op = SDL_GPU_STOREOP_STORE;
	dt.store_op = buffers.post.needsDepth() ? SDL_GPU_STOREOP_STORE : SDL_GPU_STOREOP_DONT_CARE;
	auto* pass = SDL_BeginGPURenderPass(cmd, &ct, 1, &dt);
	if (!pass) return false;
	{
		ZoneScopedN("Opaque");
		instances_.draw(view, cmd, pass, vp, list_.opaque);
		NB3D_PROFILE_COUNTER(batches, instances_.stats().batches);
		NB3D_PROFILE_COUNTER(meshInstances, instances_.stats().instances);
		NB3D_PROFILE_COUNTER(instanceDrawsSaved, instances_.stats().unbatchedDraws - instances_.stats().draws);
	}
	if (view.sky && camera.getClearFlags() == CameraClearFlags::Skybox)
		view.sky->draw(cmd, pass, camera, view);
	if (buffers.post.beforeTransparent())
	{
		SDL_EndGPURenderPass(pass);
		if (!buffers.post.execute(cache, cmd, view, list_, camera, unjittered, settings, true)) return false;
		if (list_.transparent.empty()) return buffers.post.execute(cache, cmd, view, list_, camera, unjittered, settings, false);
		ct.texture = buffers.post.color();
		ct.load_op = dt.load_op = SDL_GPU_LOADOP_LOAD;
		view.begin(cmd, MeshPass::Forward);
		pass = SDL_BeginGPURenderPass(cmd, &ct, 1, &dt);
		if (!pass) return false;
	}
	{
		ZoneScopedN("Transparent");
		list_.drawTransparent(view, cmd, pass, vp);
	}
	SDL_EndGPURenderPass(pass);
	return buffers.post.execute(cache, cmd, view, list_, camera, unjittered, settings, false);
}
