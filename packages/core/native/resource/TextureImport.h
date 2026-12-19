#pragma once
#include "Ktx2.h"
#include <cstdint>
#include <string>
#include <vector>

struct TextureImportOptions
{
	bool srgb = true;
	bool mipmaps = true;
	bool kaiser = false;
	bool border = false;
	bool preserveCoverage = false;
	float alphaCutoff = 0.5f;
	bool fade = false;
	int fadeStart = 1;
	int fadeEnd = 3;
};

struct ImportedTexture
{
	std::vector<uint8_t> ktx;
	int width = 0;
	int height = 0;
	Ktx2::Format format{};
};

ImportedTexture importTextureFromMemory(Ktx2::Bytes input, const std::string& source, const TextureImportOptions& options);
std::vector<double> importTexture(const std::string& source, const std::string& destination, const TextureImportOptions& options);
