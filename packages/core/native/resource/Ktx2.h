#pragma once

#include <cstdint>
#include <span>
#include <vector>

namespace Ktx2
{
using Bytes = std::span<const uint8_t>;

// Vulkan format IDs used by the KTX2 header. RG8 holds grayscale plus alpha.
enum class Format : uint32_t
{
	RGBA4444 = 2, BGRA4444 = 3, RGB565 = 4, BGR565 = 5,
	RGBA5551 = 6, BGRA5551 = 7, ARGB1555 = 8,
	R8 = 9, R8Srgb = 15, RG8 = 16, RG8Srgb = 22, RGBA8 = 37, RGBA8Srgb = 43, RGBA16F = 97,
	ARGB4444 = 1000340000, ABGR4444 = 1000340001,
};

struct Level
{
	uint32_t width, height;
	Bytes compressed;
	Format format;
	uint32_t storedSize() const;
	uint32_t rgbaSize() const { return width * height * (format == Format::RGBA16F ? 8 : 4); }
};

struct Image
{
	uint32_t rgbaSize = 0;
	std::vector<Level> levels;
};

// Levels are RGBA8 or linear RGBA16F. Packed sources can supply their exact base texels.
std::vector<uint8_t> encodeRgba(uint32_t width, uint32_t height, Format format, std::span<const Bytes> levels,
	Bytes packedBase = {});
// The returned level views borrow the file. An empty level list indicates failure.
Image parse(Bytes file);
bool decompressRgba(const Level& level, std::span<uint8_t> destination);
bool decompressRgba(const Image& image, std::span<uint8_t> destination);
}
