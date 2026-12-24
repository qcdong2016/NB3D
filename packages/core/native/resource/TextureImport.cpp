#include "TextureImport.h"
#include "GpuObjects.h"
#include "ResourceCache.h"
#include "Shader.h"
#include "Log.h"
#include <SDL3_image/SDL_image.h>
#include <algorithm>
#include <array>
#include <climits>
#include <cmath>
#include <cstring>
#include <memory>
#include <utility>
#define STB_IMAGE_IMPLEMENTATION
#include <stb_image.h>

namespace
{
struct Level
{
	uint32_t width, height, offset;
	uint32_t bytes() const { return width * height * 4; }
};

bool generate(const uint8_t* pixels, const std::vector<Level>& levels, const TextureImportOptions& options,
	std::vector<uint8_t>& output)
{
	auto* device = ResourceCache::get().device();
	if (!device) return false;
	auto* pipeline = Shader::computePipeline(device, "mipmap", 1, 8, 8);
	if (!pipeline) return false;
	const auto size = levels.back().offset + levels.back().bytes();
	SDL_GPUTransferBufferCreateInfo info{};
	info.size = size;
	info.usage = SDL_GPU_TRANSFERBUFFERUSAGE_DOWNLOAD;
	auto release = [device](SDL_GPUTransferBuffer* b) { SDL_ReleaseGPUTransferBuffer(device, b); };
	std::unique_ptr<SDL_GPUTransferBuffer, decltype(release)> download(SDL_CreateGPUTransferBuffer(device, &info), release);
	if (!download) return false;

	std::vector<SharedPtr<GpuBuffer>> buffers;
	buffers.push_back(GpuBuffer::upload(device, pixels, levels[0].bytes(), SDL_GPU_BUFFERUSAGE_COMPUTE_STORAGE_READ));
	if (!buffers.back()) return false;
	for (size_t i = 1; i < levels.size(); ++i)
	{
		buffers.push_back(GpuBuffer::create(device, levels[i].bytes(),
			SDL_GPU_BUFFERUSAGE_COMPUTE_STORAGE_READ | SDL_GPU_BUFFERUSAGE_COMPUTE_STORAGE_WRITE));
		if (!buffers.back()) return false;
	}
	auto* cmd = SDL_AcquireGPUCommandBuffer(device);
	if (!cmd) return false;
	for (size_t i = 1; i < levels.size(); ++i)
	{
		const auto& src = levels[i-1];
		const auto& dst = levels[i];
		uint32_t params[] = {src.width, src.height, dst.width, dst.height, options.srgb, options.kaiser, options.border, 0};
		SDL_PushGPUComputeUniformData(cmd, 0, params, sizeof(params));
		SDL_GPUStorageBufferReadWriteBinding binding{};
		binding.buffer = buffers[i]->handle();
		auto* pass = SDL_BeginGPUComputePass(cmd, nullptr, 0, &binding, 1);
		if (!pass) { SDL_CancelGPUCommandBuffer(cmd); return false; }
		SDL_BindGPUComputePipeline(pass, pipeline);
		auto* input = buffers[i-1]->handle();
		SDL_BindGPUComputeStorageBuffers(pass, 0, &input, 1);
		SDL_DispatchGPUCompute(pass, (dst.width + 7) / 8, (dst.height + 7) / 8, 1);
		SDL_EndGPUComputePass(pass);
	}
	auto* copy = SDL_BeginGPUCopyPass(cmd);
	if (!copy) { SDL_CancelGPUCommandBuffer(cmd); return false; }
	for (size_t i = 1; i < levels.size(); ++i)
	{
		SDL_GPUBufferRegion src{buffers[i]->handle(), 0, levels[i].bytes()};
		SDL_GPUTransferBufferLocation dst{download.get(), levels[i].offset};
		SDL_DownloadFromGPUBuffer(copy, &src, &dst);
	}
	SDL_EndGPUCopyPass(copy);
	auto* fence = SDL_SubmitGPUCommandBufferAndAcquireFence(cmd);
	if (!fence) return false;
	const bool ready = SDL_WaitForGPUFences(device, true, &fence, 1);
	SDL_ReleaseGPUFence(device, fence);
	if (!ready) return false;
	output.resize(size);
	auto* mapped = SDL_MapGPUTransferBuffer(device, download.get(), false);
	if (!mapped) return false;
	memcpy(output.data(), mapped, size);
	SDL_UnmapGPUTransferBuffer(device, download.get());
	return true;
}

// Choose the closest achievable alpha-test coverage without splitting equal-alpha pixels.
void matchCoverage(uint8_t* data, uint32_t bytes, int cutoff, double coverage)
{
	std::array<uint32_t, 256> histogram{};
	for (uint32_t i = 3; i < bytes; i += 4) ++histogram[data[i]];
	const double target = coverage * (bytes / 4);
	uint32_t count = 0;
	double best = target;
	int threshold = 256;
	for (int alpha = 255; alpha > 0; --alpha)
	{
		count += histogram[alpha];
		const double error = std::abs(count - target);
		if (error < best || (error == best && std::abs(alpha - cutoff) < std::abs(threshold - cutoff)))
		{
			best = error;
			threshold = alpha;
		}
	}
	if (threshold == cutoff) return;
	const float scale = (cutoff - 0.5f) / (threshold - 0.5f);
	for (uint32_t i = 3; i < bytes; i += 4)
		data[i] = uint8_t(std::min(255.0f, data[i] * scale + 0.5f));
}
}

static std::vector<uint8_t> encodeTexture(const uint8_t* pixels, uint32_t w, uint32_t h, Ktx2::Format format,
	const TextureImportOptions& options, Ktx2::Bytes packedBase)
{
	if (!pixels || !w || !h || w > 16384 || h > 16384 ||
		!(options.alphaCutoff >= 0 && options.alphaCutoff <= 1) ||
		(options.fade && (options.fadeStart < 0 || options.fadeEnd <= options.fadeStart || options.fadeEnd > 14))) return {};
	std::vector<Level> levels{{w, h, 0}};
	uint32_t offset = 0;
	while (options.mipmaps && (w > 1 || h > 1))
	{
		w = std::max(1u, w / 2);
		h = std::max(1u, h / 2);
		levels.push_back({w, h, offset});
		offset += levels.back().bytes();
	}
	std::vector<uint8_t> generated;
	if (levels.size() > 1 && !generate(pixels, levels, options, generated))
	{
		LOG_ERROR("Mipmap generation failed: {}", SDL_GetError());
		return {};
	}
	const int cutoff = int(std::ceil(options.alphaCutoff * 255));
	double coverage = 0;
	if (options.preserveCoverage && cutoff > 0)
	{
		for (uint32_t i = 3; i < levels.front().bytes(); i += 4) coverage += pixels[i] >= cutoff;
		coverage /= levels.front().bytes() / 4;
	}
	std::vector<Ktx2::Bytes> images;
	images.reserve(levels.size());
	for (uint32_t i = 0; i < levels.size(); ++i)
	{
		const auto& level = levels[i];
		const uint8_t* data = pixels;
		if (i)
		{
			auto* mip = generated.data() + level.offset;
			if (options.preserveCoverage && cutoff > 0) matchCoverage(mip, level.bytes(), cutoff, coverage);
			if (options.fade && int(i) > options.fadeStart)
			{
				float t = std::min(1.0f, float(int(i) - options.fadeStart) / std::max(1, options.fadeEnd - options.fadeStart));
				for (uint32_t j = 0; j < level.bytes(); ++j)
					if (j % 4 != 3) mip[j] = uint8_t(std::lerp(float(mip[j]), 128.0f, t) + 0.5f);
			}
			data = mip;
		}
		images.emplace_back(data, level.bytes());
	}
	return Ktx2::encodeRgba(levels[0].width, levels[0].height, format, images, packedBase);
}

static Ktx2::Format sourceFormat(SDL_Surface* image, Ktx2::Bytes file, bool srgb)
{
	using enum Ktx2::Format;
	switch (image->format)
	{
	case SDL_PIXELFORMAT_RGB565: return RGB565;
	case SDL_PIXELFORMAT_BGR565: return BGR565;
	case SDL_PIXELFORMAT_ARGB4444: return ARGB4444;
	case SDL_PIXELFORMAT_ABGR4444: return ABGR4444;
	case SDL_PIXELFORMAT_RGBA4444: return RGBA4444;
	case SDL_PIXELFORMAT_BGRA4444: return BGRA4444;
	case SDL_PIXELFORMAT_RGBA5551: return RGBA5551;
	case SDL_PIXELFORMAT_BGRA5551: return BGRA5551;
	case SDL_PIXELFORMAT_ARGB1555: return ARGB1555;
	default: break;
	}
	// SDL_image expands grayscale JPEG and gray-alpha PNG on decode.
	// Inspect the source header instead of inferring channels from pixel values.
	int w, h, channels;
	if (file.size() <= INT_MAX && stbi_info_from_memory(file.data(), int(file.size()), &w, &h, &channels))
	{
		if (channels == 2) return srgb ? RG8Srgb : RG8;
		if (channels == 1 && !SDL_SurfaceHasColorKey(image)) return srgb ? R8Srgb : R8;
	}
	if (SDL_ISPIXELFORMAT_INDEXED(image->format) && !SDL_SurfaceHasColorKey(image))
	{
		const auto* palette = SDL_GetSurfacePalette(image);
		if (palette && std::all_of(palette->colors, palette->colors + palette->ncolors, [](SDL_Color c) {
			return c.r == c.g && c.g == c.b && c.a == 255;
		})) return srgb ? R8Srgb : R8;
	}
	return srgb ? RGBA8Srgb : RGBA8;
}

static bool restoreGrayRamp(SDL_Surface* image, Ktx2::Bytes file)
{
	// SDL_image 3.4.4 maps grayscale PNG indices using N instead of N-1.
	// Only PNG color type 0 uses this implicit ramp. Keep explicit palettes intact.
	if (file.size() < 26 || memcmp(file.data(), "\x89PNG\r\n\x1a\n", 8) || file[25] != 0 ||
		!SDL_ISPIXELFORMAT_INDEXED(image->format)) return true;
	auto* palette = SDL_GetSurfacePalette(image);
	if (!palette || palette->ncolors < 2 || palette->ncolors > 256) return false;
	std::array<SDL_Color, 256> ramp{};
	for (int i = 0; i < palette->ncolors; ++i)
	{
		const auto gray = uint8_t(i * 255 / (palette->ncolors - 1));
		ramp[i] = {gray, gray, gray, palette->colors[i].a};
	}
	return SDL_SetPaletteColors(palette, ramp.data(), 0, palette->ncolors);
}

ImportedTexture importTextureFromMemory(Ktx2::Bytes input, const std::string& source, const TextureImportOptions& options)
{
	if (input.empty()) return {};
	if (input.size() <= INT_MAX && stbi_is_hdr_from_memory(input.data(), int(input.size())))
	{
		int w, h, channels;
		if (!stbi_info_from_memory(input.data(), int(input.size()), &w, &h, &channels) ||
			w <= 0 || h <= 0 || w > 16384 || h > 16384) return {};
		std::unique_ptr<float, decltype(&stbi_image_free)> hdr(
			stbi_loadf_from_memory(input.data(), int(input.size()), &w, &h, &channels, 4), stbi_image_free);
		if (!hdr) return {};
		std::vector<uint8_t> pixels(size_t(w) * h * 8);
		if (!SDL_ConvertPixelsAndColorspace(w, h, SDL_PIXELFORMAT_RGBA128_FLOAT, SDL_COLORSPACE_SRGB_LINEAR,
			0, hdr.get(), w * 16, SDL_PIXELFORMAT_RGBA64_FLOAT, SDL_COLORSPACE_SRGB_LINEAR, 0, pixels.data(), w * 8)) return {};
		const Ktx2::Bytes levels[]{pixels};
		constexpr auto format = Ktx2::Format::RGBA16F;
		return {Ktx2::encodeRgba(w, h, format, levels), w, h, format};
	}
	using Surface = std::unique_ptr<SDL_Surface, decltype(&SDL_DestroySurface)>;
	auto* stream = SDL_IOFromConstMem(input.data(), input.size());
	if (!stream) return {};
	const char* ext = std::strrchr(source.c_str(), '.');
	Surface image(IMG_LoadTyped_IO(stream, true, ext ? ext + 1 : nullptr), SDL_DestroySurface);
	if (!image || image->w > 16384 || image->h > 16384) return {};
	if (SDL_BYTESPERPIXEL(image->format) > 4 || (input.size() <= INT_MAX && stbi_is_16_bit_from_memory(input.data(), int(input.size()))))
	{
		LOG_ERROR("Unsupported high precision texture: {}", source);
		return {};
	}
	if (!restoreGrayRamp(image.get(), input)) return {};
	const auto format = sourceFormat(image.get(), input, options.srgb);
	std::vector<uint8_t> packed;
	if (SDL_ISPIXELFORMAT_PACKED(image->format) && SDL_BYTESPERPIXEL(image->format) == 2)
	{
		if (format == Ktx2::Format::RGBA8 || format == Ktx2::Format::RGBA8Srgb)
		{
			LOG_ERROR("Unsupported packed texture format: {}", SDL_GetPixelFormatName(image->format));
			return {};
		}
		const size_t row = size_t(image->w) * 2;
		packed.resize(row * image->h);
		for (int y = 0; y < image->h; ++y)
			memcpy(packed.data() + y * row, static_cast<const uint8_t*>(image->pixels) + y * image->pitch, row);
	}
	Surface rgba(SDL_ConvertSurface(image.get(), SDL_PIXELFORMAT_RGBA32), SDL_DestroySurface);
	if (!rgba || rgba->pitch != rgba->w * 4) return {};
	auto bytes = encodeTexture(static_cast<const uint8_t*>(rgba->pixels), rgba->w, rgba->h, format, options, packed);
	return {std::move(bytes), rgba->w, rgba->h, format};
}

std::vector<double> importTexture(const std::string& source, const std::string& destination, const TextureImportOptions& options)
{
	size_t size = 0;
	std::unique_ptr<void, decltype(&SDL_free)> file(SDL_LoadFile(source.c_str(), &size), SDL_free);
	if (!file) return {};
	const auto texture = importTextureFromMemory({static_cast<const uint8_t*>(file.get()), size}, source, options);
	if (texture.ktx.empty() || !SDL_SaveFile(destination.c_str(), texture.ktx.data(), texture.ktx.size())) return {};
	return {double(texture.width), double(texture.height), double(uint32_t(texture.format))};
}
