#include "Profiler.h"
#include "Texture2D.h"
#include "Ktx2.h"
#include "ResourceCache.h"
#include "GpuObjects.h"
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
	NB3D_PROFILE_FREE(texture, bytes_);
	if (tex_)
		SDL_ReleaseGPUTexture(device_, tex_);
}

bool Texture2D::load(const std::string& path)
{
	auto* device = ResourceCache::get().device();
	if (!device || !path.ends_with(".ktx2")) return false;
	size_t size = 0;
	std::unique_ptr<void, decltype(&SDL_free)> bytes(SDL_LoadFile(path.c_str(), &size), SDL_free);
	if (!bytes) return false;
	auto made = uploadKtx(device, static_cast<const uint8_t*>(bytes.get()), size);
	if (!made)
	{
		LOG_ERROR("KTX2 贴图加载失败 {}", path);
		return false;
	}
	if (tex_)
		SDL_ReleaseGPUTexture(device_, tex_);
	NB3D_PROFILE_FREE(texture, bytes_);
	bytes_ = std::exchange(made->bytes_, 0);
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
	auto result = SharedPtr<Texture2D>(new Texture2D(device, tex, info.width, info.height, std::move(path)));
	NB3D_PROFILE_TEXTURE(result->bytes_, info);
	return result;
}

SharedPtr<Texture2D> Texture2D::uploadKtx(SDL_GPUDevice* device, const uint8_t* bytes, size_t size)
{
	if (!device || !bytes) return nullptr;
	const auto image = Ktx2::parse({bytes, size});
	if (image.levels.empty()) return nullptr;
	auto transfer = GpuTransferBuffer::create(device, image.rgbaSize);
	if (!transfer) return nullptr;
	auto* mapped = static_cast<uint8_t*>(transfer->map(false));
	if (!mapped) return nullptr;
	const bool decoded = Ktx2::decompressRgba(image, {mapped, image.rgbaSize});
	transfer->unmap();
	if (!decoded) return nullptr;

	SDL_GPUTextureCreateInfo info{};
	info.type = SDL_GPU_TEXTURETYPE_2D;
	const auto format = image.levels.front().format;
	const bool srgb = format == Ktx2::Format::RGBA8Srgb || format == Ktx2::Format::R8Srgb || format == Ktx2::Format::RG8Srgb;
	info.format = format == Ktx2::Format::RGBA16F ? SDL_GPU_TEXTUREFORMAT_R16G16B16A16_FLOAT :
		srgb ? SDL_GPU_TEXTUREFORMAT_R8G8B8A8_UNORM_SRGB : SDL_GPU_TEXTUREFORMAT_R8G8B8A8_UNORM;
	info.usage = SDL_GPU_TEXTUREUSAGE_SAMPLER;
	info.width = image.levels.front().width;
	info.height = image.levels.front().height;
	info.layer_count_or_depth = 1;
	info.num_levels = uint32_t(image.levels.size());
	auto gpu = create(device, info);
	if (!gpu) return nullptr;
	auto* cmd = SDL_AcquireGPUCommandBuffer(device);
	if (!cmd) return nullptr;
	auto* pass = SDL_BeginGPUCopyPass(cmd);
	if (!pass) { SDL_CancelGPUCommandBuffer(cmd); return nullptr; }
	SDL_GPUTextureTransferInfo src{};
	src.transfer_buffer = transfer->handle();
	for (uint32_t i = 0; i < info.num_levels; ++i)
	{
		const auto& level = image.levels[i];
		SDL_GPUTextureRegion dst{};
		dst.texture = gpu->handle();
		dst.mip_level = i;
		dst.w = level.width;
		dst.h = level.height;
		dst.d = 1;
		SDL_UploadToGPUTexture(pass, &src, &dst, false);
		src.offset += level.rgbaSize();
	}
	SDL_EndGPUCopyPass(pass);
	return SDL_SubmitGPUCommandBuffer(cmd) ? gpu : nullptr;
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
