#pragma once
#include "GpuObjects.h"
#include "Texture2D.h"
#include <vector>

class PipelineCache;
class RenderSettings;

// Each viewport owns its intermediates, even when several views share one scene.
class PostProcess
{
public:
	static constexpr auto format = SDL_GPU_TEXTUREFORMAT_R16G16B16A16_FLOAT;
	SDL_GPUTexture* prepare(SDL_GPUDevice* device, uint32_t width, uint32_t height, const RenderSettings& settings);
	bool resolve(PipelineCache& cache, SDL_GPUCommandBuffer* cmd, SDL_GPUTexture* output,
		SDL_GPUTextureFormat outputFormat, const RenderSettings& settings);

private:
	struct Level
	{
		SharedPtr<Texture2D> down, up;
	};
	SharedPtr<Texture2D> scene_;
	SharedPtr<GpuSampler> sampler_;
	std::vector<Level> bloom_;
};
