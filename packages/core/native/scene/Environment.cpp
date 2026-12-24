#include "Environment.h"
#include "Camera.h"
#include "RenderStats.h"
#include "Scene.h"
#include <algorithm>
#include <cmath>

void Skybox::draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Camera& camera,
	const Scene& scene) const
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
	const auto* light = scene.gpuLight();
	const float angle = rotation * 0.01745329252f;
	const struct {
		Color zenith, horizon, ground;
		Vector4 sun, tint, panorama;
		FogUniforms fog;
	} frame{zenith, horizon, ground, {-light[4], -light[5], -light[6], std::max(0.f, sunIntensity)},
		{light[8], light[9], light[10], std::clamp(cloudCover, 0.f, 1.f)},
		{std::cos(angle), std::sin(angle), texture ? 1.f : 0.f, texture ? 0.5f / texture->height() : 0.f},
		scene.fog()};
	SDL_BindGPUGraphicsPipeline(pass, pipeline);
	SDL_BindGPUFragmentSamplers(pass, 0, &sampler, 1);
	SDL_PushGPUVertexUniformData(cmd, 0, rays.v, sizeof(rays.v));
	SDL_PushGPUFragmentUniformData(cmd, 0, &frame, sizeof(frame));
	SDL_DrawGPUPrimitives(pass, 3, 1, 0, 0);
	RenderStats::draw(RenderStats::Pass::Opaque, 3);
}
