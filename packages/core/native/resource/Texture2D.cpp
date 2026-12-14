#include "Texture2D.h"
#include "ResourceCache.h"
#include "GpuObjects.h"
#include <SDL3_image/SDL_image.h>
#include <SDL3/SDL.h>
#include <cstring>
#include <memory>
#include <utility>
#include "Log.h"

Texture2D::Texture2D() : Resource({}), device_(nullptr), tex_(nullptr), w_(0), h_(0) {}

Texture2D::Texture2D(SDL_GPUDevice* device, SDL_GPUTexture* tex, uint32_t w, uint32_t h, std::string path) :
	Resource(std::move(path)), device_(device), tex_(tex), w_(w), h_(h)
{
}

Texture2D::~Texture2D()
{
	if (tex_)
		SDL_ReleaseGPUTexture(device_, tex_);
}

std::vector<double> Texture2D::transcodePng(std::string source, std::string destination)
{
	using Surface = std::unique_ptr<SDL_Surface, decltype(&SDL_DestroySurface)>;
	Surface image(IMG_Load(source.c_str()), SDL_DestroySurface);
	if (!image) return {};
	Surface rgba(SDL_ConvertSurface(image.get(), SDL_PIXELFORMAT_RGBA32), SDL_DestroySurface);
	if (!rgba || !IMG_SavePNG(rgba.get(), destination.c_str())) return {};
	return {double(rgba->w), double(rgba->h)};
}

bool Texture2D::load(const std::string& path)
{
	auto* device = ResourceCache::get().device();
	if (!device)
		return false;
	SDL_Surface* image = IMG_Load(path.c_str());
	if (!image)
		return false;
	SDL_Surface* surf = SDL_ConvertSurface(image, SDL_PIXELFORMAT_RGBA32);
	SDL_DestroySurface(image);
	if (!surf)
	{
		LOG_ERROR("贴图加载失败 不显示 {}", path);
		return false;
	}
	SharedPtr<Texture2D> made = upload(device, surf->pixels, (uint32_t)surf->w, (uint32_t)surf->h, surf->pitch, surf->format, path);
	SDL_DestroySurface(surf);
	if (!made)
	{
		LOG_ERROR("贴图加载失败 不显示 上传 {}", path);
		return false;
	}
	if (tex_)
		SDL_ReleaseGPUTexture(device_, tex_);
	device_ = made->device_;
	tex_ = made->tex_;
	w_ = made->w_;
	h_ = made->h_;
	path_ = path;
	made->tex_ = nullptr;
	return true;
}

SharedPtr<Texture2D> Texture2D::create(SDL_GPUDevice* device, const SDL_GPUTextureCreateInfo& info, std::string path)
{
	if (!device)
		return nullptr;
	SDL_GPUTexture* tex = SDL_CreateGPUTexture(device, &info);
	if (!tex)
	{
		LOG_ERROR("贴图上传失败 Create {}x{} {}", info.width, info.height, SDL_GetError());
		return nullptr;
	}
	return SharedPtr<Texture2D>(new Texture2D(device, tex, info.width, info.height, std::move(path)));
}

SharedPtr<Texture2D> Texture2D::uploadRGBA(SDL_GPUDevice* device, const void* rgba, uint32_t w, uint32_t h, std::string path)
{
	return upload(device, rgba, w, h, (int)w * 4, SDL_PIXELFORMAT_RGBA32, std::move(path));
}

SharedPtr<Texture2D> Texture2D::upload(SDL_GPUDevice* device, const void* pixels, uint32_t w, uint32_t h, int pitch, SDL_PixelFormat format, std::string path)
{
	if (!device || !pixels || !w || !h || pitch <= 0)
		return nullptr;
	const SDL_PixelFormatDetails* det = SDL_GetPixelFormatDetails(format);
	if (!det)
	{
		LOG_ERROR("贴图上传失败 未知格式 {}", SDL_GetPixelFormatName(format));
		return nullptr;
	}
	SDL_GPUTextureFormat gpu = SDL_GPU_TEXTUREFORMAT_R8G8B8A8_UNORM;
	int srcBpp = det->bytes_per_pixel;
	bool pad = false;
	switch (format)
	{
	case SDL_PIXELFORMAT_RGBA32:
		break;
	case SDL_PIXELFORMAT_BGRA32:
		gpu = SDL_GPU_TEXTUREFORMAT_B8G8R8A8_UNORM;
		break;
	case SDL_PIXELFORMAT_RGB24:
		pad = true;
		break;
	case SDL_PIXELFORMAT_BGR24:
		gpu = SDL_GPU_TEXTUREFORMAT_B8G8R8A8_UNORM;
		pad = true;
		break;
	default:
		LOG_ERROR("贴图上传失败 不支持 {}", SDL_GetPixelFormatName(format));
		return nullptr;
	}
	if (pitch < (int)w * srcBpp)
		return nullptr;
	SDL_GPUTextureCreateInfo ti{};
	ti.type = SDL_GPU_TEXTURETYPE_2D;
	ti.format = gpu;
	ti.usage = SDL_GPU_TEXTUREUSAGE_SAMPLER;
	ti.width = w;
	ti.height = h;
	ti.layer_count_or_depth = 1;
	ti.num_levels = 1;
	SharedPtr<Texture2D> tex = create(device, ti, std::move(path));
	if (!tex)
		return nullptr;
	uint32_t bytes = w * h * 4;
	SharedPtr<GpuTransferBuffer> xfer = GpuTransferBuffer::create(device, bytes);
	if (!xfer)
	{
		LOG_ERROR("贴图上传失败 transfer {}x{} bytes={} {}", w, h, bytes, SDL_GetError());
		return nullptr;
	}
	void* map = xfer->map(false);
	if (!map)
	{
		LOG_ERROR("贴图上传失败 map {}x{} {}", w, h, SDL_GetError());
		return nullptr;
	}
	const uint8_t* srcPx = (const uint8_t*)pixels;
	uint8_t* dstPx = (uint8_t*)map;
	for (uint32_t y = 0; y < h; ++y)
	{
		const uint8_t* row = srcPx + (size_t)y * pitch;
		uint8_t* out = dstPx + (size_t)y * w * 4;
		if (!pad)
			memcpy(out, row, (size_t)w * 4);
		else
		{
			for (uint32_t x = 0; x < w; ++x)
			{
				out[x * 4 + 0] = row[x * 3 + 0];
				out[x * 4 + 1] = row[x * 3 + 1];
				out[x * 4 + 2] = row[x * 3 + 2];
				out[x * 4 + 3] = 255;
			}
		}
	}
	xfer->unmap();
	SDL_GPUCommandBuffer* cmd = SDL_AcquireGPUCommandBuffer(device);
	if (!cmd)
	{
		LOG_ERROR("贴图上传失败 cmd {}x{} {}", w, h, SDL_GetError());
		return nullptr;
	}
	SDL_GPUCopyPass* copy = SDL_BeginGPUCopyPass(cmd);
	if (!copy)
	{
		LOG_ERROR("贴图上传失败 copy {}x{} {}", w, h, SDL_GetError());
		SDL_CancelGPUCommandBuffer(cmd);
		return nullptr;
	}
	SDL_GPUTextureTransferInfo src{};
	src.transfer_buffer = xfer->handle();
	src.pixels_per_row = w;
	SDL_GPUTextureRegion dst{};
	dst.texture = tex->handle();
	dst.w = w;
	dst.h = h;
	dst.d = 1;
	SDL_UploadToGPUTexture(copy, &src, &dst, false);
	SDL_EndGPUCopyPass(copy);
	SDL_SubmitGPUCommandBuffer(cmd);
	return tex;
}
