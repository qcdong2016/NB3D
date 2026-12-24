#include "Ktx2.h"
#include <zstd.h>
#include <algorithm>
#include <bit>
#include <cstring>
#include <string_view>

namespace Ktx2
{
namespace
{
// https://github.khronos.org/KTX-Specification/ktxspec.v2.html
constexpr uint8_t identifier[] = {0xAB, 'K', 'T', 'X', ' ', '2', '0', 0xBB, 13, 10, 26, 10};
struct Layout
{
	// Component order from least significant to most significant bit.
	std::string_view order;
	uint8_t bits[4];
	uint8_t bytes;
	bool srgb = false;
	uint32_t typeSize() const { return bytes == 8 || (order.size() > 2 && bytes == 2) ? 2 : 1; }
};

Layout layout(Format format)
{
	using enum Format;
	switch (format)
	{
	case R8: case R8Srgb: return {"r", {8}, 1, format == R8Srgb};
	case RG8: case RG8Srgb: return {"rg", {8,8}, 2, format == RG8Srgb};
	case RGBA16F: return {"rgba", {16,16,16,16}, 8};
	case RGBA8: case RGBA8Srgb: return {"rgba", {8,8,8,8}, 4, format == RGBA8Srgb};
	case RGB565: return {"bgr", {5,6,5}, 2};
	case BGR565: return {"rgb", {5,6,5}, 2};
	case RGBA4444: return {"abgr", {4,4,4,4}, 2};
	case BGRA4444: return {"argb", {4,4,4,4}, 2};
	case ARGB4444: return {"bgra", {4,4,4,4}, 2};
	case ABGR4444: return {"rgba", {4,4,4,4}, 2};
	case RGBA5551: return {"abgr", {1,5,5,5}, 2};
	case BGRA5551: return {"argb", {1,5,5,5}, 2};
	case ARGB1555: return {"bgra", {5,5,5,1}, 2};
	}
	return {};
}

constexpr size_t channelIndex(char channel)
{
	return std::string_view("rgba").find(channel);
}

constexpr uint32_t zstandard = 2;
constexpr uint32_t headerSize = 80, indexSize = 24;

bool validDimensions(uint32_t w, uint32_t h, size_t count)
{
	return w && h && w <= 16384 && h <= 16384 && count && count <= std::bit_width(std::max(w, h));
}

uint32_t read32(Bytes file, size_t pos)
{
	return uint32_t(file[pos]) | uint32_t(file[pos + 1]) << 8 |
		uint32_t(file[pos + 2]) << 16 | uint32_t(file[pos + 3]) << 24;
}

uint64_t read64(Bytes file, size_t pos)
{
	return read32(file, pos) | uint64_t(read32(file, pos + 4)) << 32;
}

void write32(std::span<uint8_t> file, size_t pos, uint32_t value)
{
	for (unsigned i = 0; i < 4; ++i) file[pos + i] = uint8_t(value >> (8 * i));
}

void write64(std::span<uint8_t> file, size_t pos, uint64_t value)
{
	write32(file, pos, uint32_t(value));
	write32(file, pos + 4, uint32_t(value >> 32));
}

std::vector<uint8_t> descriptor(const Layout& format)
{
	// Khronos basic DFD v2, BT.709 RGBSDA, one texel per block.
	const uint32_t dfdSize = 28 + 16 * uint32_t(format.order.size());
	std::vector<uint8_t> dfd(dfdSize);
	write32(dfd, 0, dfdSize);
	dfd[8] = 2;
	dfd[10] = uint8_t(dfdSize - 4);
	dfd[12] = 1;
	dfd[13] = 1;
	dfd[14] = format.srgb ? 2 : 1;
	dfd[20] = format.bytes;
	uint8_t offset = 0;
	for (size_t i = 0; i < format.order.size(); ++i)
	{
		const size_t sample = 28 + 16 * i;
		const auto channel = channelIndex(format.order[i]);
		dfd[sample] = offset;
		dfd[sample + 2] = format.bits[i] - 1;
		dfd[sample + 3] = channel == 3 ? (format.srgb ? 0x1f : 0x0f) : uint8_t(channel);
		if (format.bytes == 8)
		{
			dfd[sample + 3] |= 0xc0; // Signed floating point.
			write32(dfd, sample + 8, std::bit_cast<uint32_t>(-1.f));
			write32(dfd, sample + 12, std::bit_cast<uint32_t>(1.f));
		}
		else write32(dfd, sample + 12, (1u << format.bits[i]) - 1);
		offset += format.bits[i];
	}
	return dfd;
}

void pack(const Layout& format, Bytes rgba, std::span<uint8_t> dst)
{
	for (size_t i = 0; i < rgba.size() / 4; ++i)
	{
		const auto* pixel = rgba.data() + i * 4;
		if (format.order.size() <= 2)
		{
			dst[i * format.bytes] = pixel[0];
			if (format.bytes == 2) dst[i * 2 + 1] = pixel[3];
			continue;
		}
		uint32_t word = 0;
		for (size_t c = format.order.size(); c-- > 0;)
		{
			const uint32_t mask = (1u << format.bits[c]) - 1;
			const uint32_t value = pixel[channelIndex(format.order[c])];
			word = (word << format.bits[c]) | ((value * mask + 127) / 255);
		}
		dst[2 * i] = uint8_t(word);
		dst[2 * i + 1] = uint8_t(word >> 8);
	}
}

Level dimensions(uint32_t w, uint32_t h, uint32_t mip, Format format)
{
	return {std::max(1u, w >> mip), std::max(1u, h >> mip), {}, format};
}
}

uint32_t Level::storedSize() const
{
	return width * height * layout(format).bytes;
}

std::vector<uint8_t> encodeRgba(uint32_t w, uint32_t h, Format format, std::span<const Bytes> levels, Bytes packedBase)
{
	const auto texel = layout(format);
	if (!texel.bytes || !validDimensions(w, h, levels.size())) return {};
	const uint32_t count = uint32_t(levels.size());
	const uint32_t dfdOffset = headerSize + count * indexSize;
	const auto dfd = descriptor(texel);
	std::vector<uint8_t> file(dfdOffset + dfd.size());
	memcpy(file.data(), identifier, sizeof(identifier));
	write32(file, 12, uint32_t(format));
	write32(file, 16, texel.typeSize()); // typeSize
	write32(file, 20, w);
	write32(file, 24, h);
	write32(file, 36, 1); // faceCount
	write32(file, 40, count);
	write32(file, 44, zstandard);
	write32(file, 48, dfdOffset);
	write32(file, 52, uint32_t(dfd.size()));
	memcpy(file.data() + dfdOffset, dfd.data(), dfd.size());

	std::vector<uint8_t> packed;
	// KTX2 stores the smallest mip first. Supercompressed levels have no padding.
	for (uint32_t i = count; i-- > 0;)
	{
		const auto level = dimensions(w, h, i, format);
		auto data = levels[i];
		if (data.size() != level.rgbaSize()) return {};
		if (i == 0 && !packedBase.empty())
		{
			if (packedBase.size() != level.storedSize()) return {};
			data = packedBase;
		}
		else if (texel.bytes < 4)
		{
			packed.resize(level.storedSize());
			pack(texel, data, packed);
			data = packed;
		}
		const size_t offset = file.size();
		const size_t capacity = ZSTD_compressBound(data.size());
		file.resize(offset + capacity);
		const size_t length = ZSTD_compress(file.data() + offset, capacity, data.data(), data.size(), 3);
		if (ZSTD_isError(length)) return {};
		file.resize(offset + length);
		const size_t entry = headerSize + i * indexSize;
		write64(file, entry, offset);
		write64(file, entry + 8, length);
		write64(file, entry + 16, data.size());
	}
	return file;
}

// This parser accepts the KTX2 subset used by NB3D's texture importer.
// - Single 2D images up to 16384 pixels per axis. RGB8 sources are stored as RGBA8.
// - R8 (gray), RG8 (gray and alpha), RGBA8 in UNORM or sRGB, plus the packed
//   565, 4444 and 5551/1555 UNORM channel orders listed in layout().
// - An explicit base level, optionally followed by a partial or full mip chain.
// - The exact basic DFD emitted by descriptor(), with optional key/value metadata.
// - Zstandard-compressed levels packed contiguously, smallest mip first.
// Arrays, cubemaps, 3D textures, GPU block formats, and other compression
// schemes (including uncompressed storage) are unsupported.
Image parse(Bytes file)
{
	if (file.size() < headerSize || memcmp(file.data(), identifier, sizeof(identifier))) return {};
	const auto format = Format(read32(file, 12));
	const auto texel = layout(format);
	const uint32_t w = read32(file, 20), h = read32(file, 24), count = read32(file, 40);
	if (!texel.bytes || read32(file, 16) != texel.typeSize() ||
		!validDimensions(w, h, count) || read32(file, 28) || read32(file, 32) ||
		read32(file, 36) != 1 || read32(file, 44) != zstandard || read64(file, 64) || read64(file, 72)) return {};

	Image image;
	const uint32_t dfdOffset = headerSize + count * indexSize;
	const auto dfd = descriptor(texel);
	size_t offset = dfdOffset + dfd.size();
	if (file.size() < offset || read32(file, 48) != dfdOffset || read32(file, 52) != dfd.size() ||
		memcmp(file.data() + dfdOffset, dfd.data(), dfd.size())) return {};

	// Optional key/value metadata, e.g. KTXwriter, precedes the first frame.
	const uint32_t kvOffset = read32(file, 56), kvSize = read32(file, 60);
	if (kvOffset != (kvSize ? offset : 0) || kvSize % 4 || kvSize > file.size() - offset) return {};
	offset += kvSize;
	image.levels.resize(count);
	for (uint32_t i = count; i-- > 0;)
	{
		const size_t entry = headerSize + i * indexSize;
		const uint64_t length = read64(file, entry + 8);
		auto& level = image.levels[i];
		level = dimensions(w, h, i, format);
		if (read64(file, entry) != offset || !length || length > file.size() - offset ||
			read64(file, entry + 16) != level.storedSize()) return {};
		level.compressed = file.subspan(offset, size_t(length));
		const auto size = ZSTD_getFrameContentSize(level.compressed.data(), level.compressed.size());
		if (size != ZSTD_CONTENTSIZE_UNKNOWN && size != level.storedSize()) return {};
		image.rgbaSize += level.rgbaSize();
		offset += size_t(length);
	}
	if (offset != file.size()) return {};
	return image;
}

bool decompressRgba(const Level& level, std::span<uint8_t> destination)
{
	const auto src = level.compressed;
	const auto texel = layout(level.format);
	if (!texel.bytes || destination.size() != level.rgbaSize()) return false;
	if (ZSTD_decompress(destination.data(), level.storedSize(), src.data(), src.size()) != level.storedSize()) return false;
	if (texel.bytes >= 4) return true;
	// Expand backwards for RGBA preview and sampling without changing the stored texels.
	for (size_t i = destination.size() / 4; i-- > 0;)
	{
		const auto* data = destination.data() + i * texel.bytes;
		auto* rgba = destination.data() + 4 * i;
		if (texel.order.size() <= 2)
		{
			const uint8_t gray = data[0], alpha = texel.bytes == 2 ? data[1] : 255;
			rgba[0] = rgba[1] = rgba[2] = gray;
			rgba[3] = alpha;
			continue;
		}
		uint32_t word = data[0] | uint32_t(data[1]) << 8;
		rgba[3] = 255;
		for (size_t c = 0; c < texel.order.size(); ++c)
		{
			const uint32_t mask = (1u << texel.bits[c]) - 1;
			rgba[channelIndex(texel.order[c])] = uint8_t(((word & mask) * 255 + mask / 2) / mask);
			word >>= texel.bits[c];
		}
	}
	return true;
}

bool decompressRgba(const Image& image, std::span<uint8_t> destination)
{
	if (image.levels.empty() || destination.size() != image.rgbaSize) return false;
	for (const auto& level : image.levels)
	{
		if (destination.size() < level.rgbaSize() || !decompressRgba(level, destination.first(level.rgbaSize()))) return false;
		destination = destination.subspan(level.rgbaSize());
	}
	return destination.empty();
}
}
