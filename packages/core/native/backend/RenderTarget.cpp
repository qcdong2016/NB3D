#include "RenderTarget.h"

bool RenderTarget::matches(uint32_t width, uint32_t height, SDL_GPUTextureFormat format) const
{
	return depth_ && depth_->width() == width && depth_->height() == height && format_ == format;
}

bool RenderTarget::resize(SDL_GPUDevice* device, uint32_t width, uint32_t height, SDL_GPUTextureFormat format)
{
	if (matches(width, height, format)) return true;

	SDL_GPUTextureCreateInfo info{};
	info.type = SDL_GPU_TEXTURETYPE_2D;
	info.width = width;
	info.height = height;
	info.layer_count_or_depth = 1;
	info.num_levels = 1;
	SharedPtr<Texture2D> color;
	if (format != SDL_GPU_TEXTUREFORMAT_INVALID)
	{
		info.format = format;
		info.usage = SDL_GPU_TEXTUREUSAGE_COLOR_TARGET | SDL_GPU_TEXTUREUSAGE_SAMPLER;
		color = Texture2D::create(device, info);
		if (!color) return false;
	}
	info.format = SDL_GPU_TEXTUREFORMAT_D32_FLOAT;
	info.usage = SDL_GPU_TEXTUREUSAGE_DEPTH_STENCIL_TARGET;
	auto depth = Texture2D::create(device, info);
	if (!depth) return false;

	color_ = std::move(color);
	depth_ = std::move(depth);
	format_ = format;
	return true;
}
