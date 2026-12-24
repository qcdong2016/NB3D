#include "Environment.h"
#include "Camera.h"
#include "RenderStats.h"
#include "Renderer.h"
#include "Scene.h"
#include "PipelineCache.h"
#include <algorithm>
#include <cmath>

void Skybox::draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Camera& camera,
	const RenderView& renderView) const
{
	auto& cache = PipelineCache::get();
	auto* pipeline = cache.fullscreen(MaterialKind::Skybox, cache.format(), SDL_GPU_COMPAREOP_EQUAL);
	if (!pipeline) return;
	const auto& fallback = cache.defaultMaterial();
	auto* texture = getPanorama();
	if (texture && (!texture->handle() || !texture->height())) texture = nullptr;
	const SDL_GPUTextureSamplerBinding sampler{
		texture ? texture->handle() : fallback.map->handle(), fallback.sampler->handle()};
	// Reconstruct world rays from the lens and camera orientation, ignoring translation.
	auto view = camera.view();
	view._41 = view._42 = view._43 = 0.f;
	const auto rays = (camera.proj(float(camera.width()) / camera.height()) * view).inverse();
	const auto& sun = renderView.data.sun[0];
	const float angle = rotation * 0.01745329252f;
	const struct {
		Color zenith, horizon, ground;
		Vector4 sun, tint, panorama;
		FogUniforms fog;
	} frame{renderView.data.zenith, renderView.data.horizon, renderView.data.ground, {-sun.direction.x, -sun.direction.y, -sun.direction.z, std::max(0.f, sunIntensity)},
		{sun.color.x, sun.color.y, sun.color.z, std::clamp(cloudCover, 0.f, 1.f)},
		{std::cos(angle), std::sin(angle), texture ? 1.f : 0.f, texture ? 0.5f / texture->height() : 0.f},
		renderView.data.fog};
	SDL_BindGPUGraphicsPipeline(pass, pipeline);
	SDL_BindGPUFragmentSamplers(pass, 0, &sampler, 1);
	SDL_PushGPUVertexUniformData(cmd, 0, rays.v, sizeof(rays.v));
	SDL_PushGPUFragmentUniformData(cmd, 0, &frame, sizeof(frame));
	SDL_DrawGPUPrimitives(pass, 3, 1, 0, 0);
	RenderStats::draw(RenderStats::Pass::Opaque, 3);
}

void ReflectionProbe::onSceneSet(Scene* scene)
{
	if (auto* previous = getScene()) std::erase(previous->m_world.probes, this);
	if (scene) scene->m_world.probes.push_back(this);
}
