#include "FontAtlas.h"
#include FT_ADVANCES_H
#include <algorithm>
#include <cmath>

namespace NB3DUI {

namespace {
constexpr int AtlasSize = 1024;

template<class Callback>
void forEachCodepoint(std::string_view text, Callback callback)
{
	const char* cursor = text.data();
	size_t remaining = text.size();
	while (remaining)
		callback(SDL_StepUTF8(&cursor, &remaining));
}

template<class Callback>
void forEachFamily(std::string_view stack, Callback callback)
{
	if (stack.empty()) stack = "ui";
	while (!stack.empty())
	{
		const auto comma = stack.find(',');
		auto name = comma == std::string_view::npos ? stack : stack.substr(0, comma);
		while (!name.empty() && (name.front() == ' ' || name.front() == '\t')) name.remove_prefix(1);
		while (!name.empty() && (name.back() == ' ' || name.back() == '\t')) name.remove_suffix(1);
		if (name.size() >= 2 && (name.front() == '"' || name.front() == '\'') && name.back() == name.front())
			name = name.substr(1, name.size() - 2);
		if (!name.empty()) callback(name);
		if (comma == std::string_view::npos) break;
		stack.remove_prefix(comma + 1);
	}
}
}

FontAtlas::Face::~Face()
{
	if (ft) FT_Done_Face(ft);
}

FontAtlas::FontAtlas(GpuPainter& painter) : painter_(painter) {}

FontAtlas::~FontAtlas()
{
	for (auto& entry : families_)
		for (auto& face : entry.second)
			for (auto& page : face->atlas.pages)
				painter_.release(page.texture);
	families_.clear();
	if (library_) FT_Done_FreeType(library_);
}

bool FontAtlas::load(std::string_view family, const char* path)
{
	if (!library_ && FT_Init_FreeType(&library_)) return false;
	FT_Face ft{};
	if (FT_New_Face(library_, path, 0, &ft)) return false;
	auto face = std::make_unique<Face>();
	face->ft = ft;
	families_[std::string(family)].push_back(std::move(face));
	return true;
}

FontAtlas::Face* FontAtlas::faceFor(Uint32 codepoint, std::string_view family)
{
	Face* found = nullptr;
	forEachFamily(family, [&](std::string_view name) {
		if (found) return;
		const auto it = families_.find(std::string(name));
		if (it == families_.end()) return;
		for (auto& face : it->second)
			if (FT_Get_Char_Index(face->ft, codepoint)) { found = face.get(); return; }
	});
	return found;
}

const FontAtlas::Glyph& FontAtlas::glyph(Face& face, Uint32 codepoint, int size)
{
	const auto key = (Uint64(size) << 32) | codepoint;
	auto found = face.atlas.glyphs.find(key);
	if (found != face.atlas.glyphs.end()) return found->second;
	return face.atlas.glyphs.emplace(key, rasterize(face, codepoint, size)).first->second;
}

FontAtlas::Glyph FontAtlas::rasterize(Face& face, Uint32 codepoint, int size)
{
	Glyph result;
	if (FT_Set_Pixel_Sizes(face.ft, 0, size) ||
	    FT_Load_Char(face.ft, codepoint, FT_LOAD_RENDER | FT_LOAD_TARGET_NORMAL))
		return result;

	const auto* slot = face.ft->glyph;
	const auto& bitmap = slot->bitmap;
	const int w = int(bitmap.width), h = int(bitmap.rows);
	result.left = slot->bitmap_left;
	result.top = slot->bitmap_top;
	result.advance = float(slot->advance.x) / 64.f;
	if (!w || !h || w + 2 >= AtlasSize || h + 2 >= AtlasSize ||
	    (bitmap.pixel_mode != FT_PIXEL_MODE_GRAY && bitmap.pixel_mode != FT_PIXEL_MODE_MONO))
		return result;

	auto& atlas = face.atlas;
	if (!atlas.pages.empty() && atlas.pages.back().x + w + 1 >= AtlasSize)
	{
		auto& page = atlas.pages.back();
		page.x = 1;
		page.y += page.row + 2;
		page.row = 0;
	}
	if (atlas.pages.empty() || atlas.pages.back().y + h + 1 >= AtlasSize)
	{
		auto* texture = painter_.texture(AtlasSize, AtlasSize);
		if (!texture && painter_.hasDevice()) return result;
		atlas.pages.push_back({texture});
	}

	auto& page = atlas.pages.back();
	std::vector<Uint8> rgba(size_t(w) * h * 4, 255);
	for (int y = 0; y < h; ++y)
	{
		const auto* row = bitmap.pitch >= 0 ? bitmap.buffer + y * bitmap.pitch
			: bitmap.buffer + (h - 1 - y) * -bitmap.pitch;
		for (int x = 0; x < w; ++x)
		{
			const bool mono = bitmap.pixel_mode == FT_PIXEL_MODE_MONO;
			rgba[(size_t(y) * w + x) * 4 + 3] = mono
				? ((row[x / 8] & (0x80 >> (x % 8))) ? 255 : 0)
				: Uint8(unsigned(row[x]) * 255 / std::max(1, int(bitmap.num_grays) - 1));
		}
	}
	const SDL_Rect rect{page.x, page.y, w, h};
	if (page.texture) painter_.upload(page.texture, rect, rgba.data());
	result.rect = rect;
	result.page = int(atlas.pages.size()) - 1;
	page.x += w + 2;
	page.row = std::max(page.row, h);
	return result;
}

float FontAtlas::width(std::string_view text, int size, std::string_view family)
{
	float result = 0;
	forEachCodepoint(text, [&](Uint32 codepoint) { result += width(char32_t(codepoint), size, family); });
	return result;
}

float FontAtlas::width(char32_t codepoint, int size, std::string_view family)
{
	auto* face = faceFor(codepoint, family);
	if (!face) return 0;
	if (const auto found = face->advances.find(codepoint); found != face->advances.end())
		return found->second * size;
	FT_Fixed advance;
	if (FT_IS_SCALABLE(face->ft) && face->ft->units_per_EM &&
	    !FT_Get_Advance(face->ft, FT_Get_Char_Index(face->ft, codepoint), FT_LOAD_NO_SCALE, &advance))
	{
		const float em = float(advance) / face->ft->units_per_EM;
		face->advances.emplace(codepoint, em);
		return em * size;
	}
	return glyph(*face, codepoint, size).advance;
}

void FontAtlas::draw(std::string_view text, int size, float x, float top, SDL_Color color, std::string_view family,
	std::vector<PaintRect>& out)
{
	const int pixelSize = std::max(1, int(std::round(size * pixelScale_)));
	const float baseline = std::round((top + size) * pixelScale_);
	forEachCodepoint(text, [&](Uint32 codepoint) {
		if (auto* face = faceFor(codepoint, family))
		{
			const auto& item = glyph(*face, codepoint, pixelSize);
			if (item.page >= 0)
			{
				const SDL_FRect uv{float(item.rect.x) / AtlasSize, float(item.rect.y) / AtlasSize,
					float(item.rect.w) / AtlasSize, float(item.rect.h) / AtlasSize};
				const SDL_FRect dst{(std::round(x * pixelScale_) + item.left) / pixelScale_,
					(baseline - item.top) / pixelScale_, item.rect.w / pixelScale_, item.rect.h / pixelScale_};
				out.push_back({face->atlas.pages[item.page].texture, dst, uv, color});
			}
		}
		x += width(char32_t(codepoint), size, family);
	});
}

}
