#include "PostProcess.h"
#include "Environment.h"
#include "Camera.h"
#include "PipelineCache.h"
#include "RenderStats.h"
#include <algorithm>
#include <cmath>

namespace {

enum class Stage { Prefilter, Downsample, Upsample, Composite };

SharedPtr<Texture2D> attachment(SDL_GPUDevice* device, uint32_t width, uint32_t height,
	SDL_GPUTextureFormat format = PostProcess::format)
{
	SDL_GPUTextureCreateInfo info{};
	info.type = SDL_GPU_TEXTURETYPE_2D;
	info.format = format;
	info.usage = SDL_GPU_TEXTUREUSAGE_COLOR_TARGET | SDL_GPU_TEXTUREUSAGE_SAMPLER;
	info.width = width;
	info.height = height;
	info.layer_count_or_depth = info.num_levels = 1;
	return Texture2D::create(device, info);
}

SharedPtr<GpuSampler> clampSampler(SDL_GPUDevice* device, SDL_GPUFilter filter)
{
	SDL_GPUSamplerCreateInfo info{};
	info.min_filter = info.mag_filter = filter;
	info.address_mode_u = info.address_mode_v = info.address_mode_w = SDL_GPU_SAMPLERADDRESSMODE_CLAMP_TO_EDGE;
	return GpuSampler::create(device, info);
}

template<class Uniforms>
bool fullscreen(SDL_GPUCommandBuffer* cmd, SDL_GPUGraphicsPipeline* pipeline, SDL_GPUTexture* target,
	const SDL_GPUTextureSamplerBinding (&bindings)[2], const Uniforms& frame,
	SDL_GPULoadOp load = SDL_GPU_LOADOP_DONT_CARE)
{
	SDL_GPUColorTargetInfo color{};
	color.texture = target;
	color.load_op = load;
	color.store_op = SDL_GPU_STOREOP_STORE;
	auto* pass = SDL_BeginGPURenderPass(cmd, &color, 1, nullptr);
	if (!pass) return false;
	SDL_BindGPUGraphicsPipeline(pass, pipeline);
	SDL_BindGPUFragmentSamplers(pass, 0, bindings, 2);
	SDL_PushGPUFragmentUniformData(cmd, 0, &frame, sizeof(frame));
	SDL_DrawGPUPrimitives(pass, 3, 1, 0, 0);
	SDL_EndGPURenderPass(pass);
	RenderStats::draw(RenderStats::Pass::PostProcess, 3);
	return true;
}

}

SDL_GPUTexture* PostProcess::prepare(SDL_GPUDevice* device, uint32_t width, uint32_t height,
	const RenderSettings& settings)
{
	if (!settings.ssao || settings.ssaoIntensity <= 0.f)
		occlusion_ = nullptr;
	else
	{
		if (!nearest_) nearest_ = clampSampler(device, SDL_GPU_FILTER_NEAREST);
		const auto w = (width + 1) / 2, h = (height + 1) / 2;
		if (!occlusion_ || occlusion_->width() != w || occlusion_->height() != h)
			occlusion_ = attachment(device, w, h, SDL_GPU_TEXTUREFORMAT_R16G16_FLOAT);
	}
	if (!settings.hdr)
	{
		scene_ = nullptr;
		bloom_.clear();
		return nullptr;
	}
	if (!sampler_)
	{
		sampler_ = clampSampler(device, SDL_GPU_FILTER_LINEAR);
		if (!sampler_) return nullptr;
	}
	const bool bloom = settings.bloom && settings.bloomIntensity > 0.f;
	if (!bloom) bloom_.clear();
	if (!scene_ || scene_->width() != width || scene_->height() != height)
	{
		bloom_.clear();
		scene_ = attachment(device, width, height);
		if (!scene_) return nullptr;
	}
	if (bloom && bloom_.empty())
	{
		// Separate reconstruction targets keep the original scale available for scattering.
		constexpr int maxLevels = 6;
		for (int i = 0; i < maxLevels; ++i)
		{
			width = (width + 1) / 2;
			height = (height + 1) / 2;
			const bool last = i + 1 == maxLevels || std::min(width, height) <= 2;
			Level level;
			level.down = attachment(device, width, height);
			if (!last) level.up = attachment(device, width, height);
			if (!level.down || (!last && !level.up))
			{
				bloom_.clear();
				break;
			}
			bloom_.push_back(std::move(level));
			if (last) break;
		}
	}
	return scene_->handle();
}

bool PostProcess::occlude(PipelineCache& cache, SDL_GPUCommandBuffer* cmd, SDL_GPUTexture* color,
	SDL_GPUTexture* depth, const Camera& camera, const RenderSettings& settings)
{
	auto* estimate = cache.fullscreen(MaterialKind::SSAO, SDL_GPU_TEXTUREFORMAT_R16G16_FLOAT);
	auto* apply = cache.fullscreen(MaterialKind::SSAO, cache.format(), SDL_GPU_COMPAREOP_INVALID,
		PipelineCache::Composite::Multiply);
	if (!estimate || !apply) return false;
	const float w = float(camera.width()), h = float(camera.height());
	const auto projection = camera.proj(w / h);
	struct {
		Vector4 lens, texel, effect;
	} frame{{1.f / projection._11, 1.f / projection._22, projection._33, projection._43},
		{1.f / w, 1.f / h, 1.f / occlusion_->width(), 1.f / occlusion_->height()},
		{std::clamp(settings.ssaoRadius, 0.05f, 3.f), std::clamp(settings.ssaoIntensity, 0.f, 4.f),
			std::clamp(settings.ssaoBias, 0.f, 0.3f), 0.f}};
	SDL_GPUTextureSamplerBinding bindings[] = {{depth, nearest_->handle()}, {depth, nearest_->handle()}};
	if (!fullscreen(cmd, estimate, occlusion_->handle(), bindings, frame)) return false;
	frame.effect.w = 1.f;
	bindings[1].texture = occlusion_->handle();
	return fullscreen(cmd, apply, color, bindings, frame, SDL_GPU_LOADOP_LOAD);
}

bool PostProcess::resolve(PipelineCache& cache, SDL_GPUCommandBuffer* cmd, SDL_GPUTexture* output,
	SDL_GPUTextureFormat outputFormat, const RenderSettings& settings)
{
	auto* composite = cache.fullscreen(MaterialKind::PostProcess, outputFormat);
	auto* filter = bloom_.empty() ? nullptr : cache.fullscreen(MaterialKind::PostProcess, format);
	if (!composite) return false;
	const float strength = filter ? std::clamp(settings.bloomIntensity, 0.f, 3.f) : 0.f;
	auto draw = [&](Stage stage, Texture2D* source, Texture2D* detail, SDL_GPUTexture* target) {
		const struct {
			Vector4 sourceInfo;
			Vector4 effect;
		} frame{{1.f / source->width(), 1.f / source->height(), float(stage), float(settings.toneMapping)},
			{std::exp2(std::clamp(settings.exposure, -8.f, 8.f)), std::max(0.f, settings.bloomThreshold),
				std::clamp(settings.bloomScatter, 0.f, 1.f), strength}};
		const SDL_GPUTextureSamplerBinding bindings[] = {
			{source->handle(), sampler_->handle()}, {detail->handle(), sampler_->handle()}};
		return fullscreen(cmd, stage == Stage::Composite ? composite : filter, target, bindings, frame);
	};
	auto* source = scene_.get();
	if (filter)
	{
		for (auto& level : bloom_)
		{
			const auto stage = source == scene_.get() ? Stage::Prefilter : Stage::Downsample;
			if (!draw(stage, source, source, level.down->handle())) return false;
			source = level.down.get();
		}
		for (size_t i = bloom_.size() - 1; i > 0; --i)
		{
			auto& level = bloom_[i - 1];
			if (!draw(Stage::Upsample, source, level.down.get(), level.up->handle())) return false;
			source = level.up.get();
		}
	}
	return draw(Stage::Composite, scene_.get(), source, output);
}
