#include "Environment.h"
#include "Camera.h"
#include "Log.h"
#include "RenderStats.h"
#include "Scene.h"
#include <algorithm>
#include <cmath>

static SDL_GPUGraphicsPipeline* skyPipeline(PipelineCache& cache)
{
	auto& cached = cache.passPipeline(MaterialKind::Skybox, 0);
	if (cached) return cached->handle();
	const auto* stages = cache.pass(MaterialKind::Skybox);
	if (!cache.ready() || !stages || !stages->vs || !stages->fs) return nullptr;
	SDL_GPUColorTargetDescription color{};
	color.format = cache.format();
	SDL_GPUGraphicsPipelineCreateInfo info{};
	info.vertex_shader = stages->vs->handle();
	info.fragment_shader = stages->fs->handle();
	info.primitive_type = SDL_GPU_PRIMITIVETYPE_TRIANGLELIST;
	info.rasterizer_state.cull_mode = SDL_GPU_CULLMODE_NONE;
	info.multisample_state.sample_count = SDL_GPU_SAMPLECOUNT_1;
	info.depth_stencil_state.enable_depth_test = true;
	info.depth_stencil_state.compare_op = SDL_GPU_COMPAREOP_EQUAL;
	info.target_info.num_color_targets = 1;
	info.target_info.color_target_descriptions = &color;
	info.target_info.has_depth_stencil_target = true;
	info.target_info.depth_stencil_format = SDL_GPU_TEXTUREFORMAT_D32_FLOAT;
	cached = GpuPipeline::create(cache.device(), info);
	if (!cached) LOG_ERROR("skybox pipeline: {}", SDL_GetError());
	return cached ? cached->handle() : nullptr;
}

void Skybox::draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Camera& camera,
	const Scene& scene) const
{
	auto& cache = PipelineCache::get();
	auto* pipeline = skyPipeline(cache);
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
