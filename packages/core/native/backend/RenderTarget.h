#pragma once

#include "Texture2D.h"
#include <SDL3/SDL_gpu.h>

class RenderTarget
{
public:
	bool matches(uint32_t width, uint32_t height, SDL_GPUTextureFormat format) const;
	// An invalid color format means the caller supplies the color attachment, such as a swapchain image.
	bool resize(SDL_GPUDevice* device, uint32_t width, uint32_t height, SDL_GPUTextureFormat format,
		bool sampleDepth = false);
	SDL_GPUTexture* color() const { return color_ ? color_->handle() : nullptr; }
	SDL_GPUTexture* depth() const { return depth_ ? depth_->handle() : nullptr; }

private:
	SharedPtr<Texture2D> color_;
	SharedPtr<Texture2D> depth_;
	bool sampledDepth_{};
	SDL_GPUTextureFormat format_{SDL_GPU_TEXTUREFORMAT_INVALID};
};
