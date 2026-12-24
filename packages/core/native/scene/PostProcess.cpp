#include "PostProcess.h"
#include "Environment.h"
#include "PipelineCache.h"
#include "RenderStats.h"
#include <algorithm>
#include <cmath>

namespace {

enum class Stage { Prefilter, Downsample, Upsample, Composite };

SharedPtr<Texture2D> attachment(SDL_GPUDevice* device, uint32_t width, uint32_t height)
{
	SDL_GPUTextureCreateInfo info{};
	info.type = SDL_GPU_TEXTURETYPE_2D;
	info.format = PostProcess::format;
	info.usage = SDL_GPU_TEXTUREUSAGE_COLOR_TARGET | SDL_GPU_TEXTUREUSAGE_SAMPLER;
	info.width = width;
	info.height = height;
	info.layer_count_or_depth = info.num_levels = 1;
	return Texture2D::create(device, info);
}

}

SDL_GPUTexture* PostProcess::prepare(SDL_GPUDevice* device, uint32_t width, uint32_t height,
	const RenderSettings& settings)
{
	if (!settings.hdr)
	{
		scene_ = nullptr;
		bloom_.clear();
		return nullptr;
	}
	if (!sampler_)
	{
		SDL_GPUSamplerCreateInfo info{};
		info.min_filter = info.mag_filter = SDL_GPU_FILTER_LINEAR;
		info.address_mode_u = info.address_mode_v = info.address_mode_w = SDL_GPU_SAMPLERADDRESSMODE_CLAMP_TO_EDGE;
		sampler_ = GpuSampler::create(device, info);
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
		SDL_GPUColorTargetInfo color{};
		color.texture = target;
		color.load_op = SDL_GPU_LOADOP_DONT_CARE;
		color.store_op = SDL_GPU_STOREOP_STORE;
		auto* pass = SDL_BeginGPURenderPass(cmd, &color, 1, nullptr);
		if (!pass) return false;
		SDL_BindGPUGraphicsPipeline(pass, stage == Stage::Composite ? composite : filter);
		SDL_BindGPUFragmentSamplers(pass, 0, bindings, 2);
		SDL_PushGPUFragmentUniformData(cmd, 0, &frame, sizeof(frame));
		SDL_DrawGPUPrimitives(pass, 3, 1, 0, 0);
		SDL_EndGPURenderPass(pass);
		RenderStats::draw(RenderStats::Pass::PostProcess, 3);
		return true;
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
