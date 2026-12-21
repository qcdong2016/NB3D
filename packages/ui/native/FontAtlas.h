#pragma once

#include "GpuPainter.h"
#include <ft2build.h>
#include FT_FREETYPE_H
#include <memory>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

namespace NB3DUI {

class FontAtlas {
public:
	explicit FontAtlas(GpuPainter& painter);
	~FontAtlas();
	bool load(std::string_view family, const char* path);
	void setPixelScale(float scale) { pixelScale_ = scale; }
	float pixelScale() const { return pixelScale_; }
	GpuPainter& painter() { return painter_; }
	float width(std::string_view text, int size, std::string_view family);
	float width(char32_t codepoint, int size, std::string_view family);
	void draw(std::string_view text, int size, float x, float top, SDL_Color color, std::string_view family,
		std::vector<PaintRect>& out);

private:
	struct Page {
		SDL_GPUTexture* texture{};
		int x{1}, y{1}, row{};
	};
	struct Glyph {
		int page{-1};
		SDL_Rect rect{};
		int left{}, top{};
		float advance{};
	};
	struct Atlas {
		std::vector<Page> pages;
		std::unordered_map<Uint64, Glyph> glyphs;
	};
	struct Face {
		FT_Face ft{};
		Atlas atlas;
		std::unordered_map<Uint32, float> advances;
		~Face();
	};
	Face* faceFor(Uint32 codepoint, std::string_view family);
	const Glyph& glyph(Face& face, Uint32 codepoint, int size);
	Glyph rasterize(Face& face, Uint32 codepoint, int size);

	GpuPainter& painter_;
	FT_Library library_{};
	std::unordered_map<std::string, std::vector<std::unique_ptr<Face>>> families_;
	float pixelScale_{1.f};
};

}
