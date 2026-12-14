#include "TextLayout.h"
#include <SDL3/SDL_stdinc.h>
#include <algorithm>

namespace VibeUI {
namespace {

bool space(char c) { return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f'; }

std::string normalize(std::string_view text, WhiteSpace mode)
{
	if (mode == WhiteSpace::Legacy) return std::string(text);
	const bool collapse = mode == WhiteSpace::Normal || mode == WhiteSpace::NoWrap || mode == WhiteSpace::PreLine;
	const bool preserveLines = mode == WhiteSpace::Pre || mode == WhiteSpace::PreWrap || mode == WhiteSpace::PreLine;
	std::string result;
	result.reserve(text.size());
	bool pendingSpace = false;
	for (size_t i = 0; i < text.size(); ++i)
	{
		const char c = text[i];
		if (preserveLines && (c == '\r' || c == '\n'))
		{
			result += '\n';
			pendingSpace = false;
			if (c == '\r' && i + 1 < text.size() && text[i + 1] == '\n') ++i;
		}
		else if (collapse && space(c))
			pendingSpace = !result.empty() && result.back() != '\n';
		else
		{
			if (pendingSpace) result += ' ';
			pendingSpace = false;
			if (c == '\t') result.append(8, ' ');
			else result += c;
		}
	}
	return result;
}

struct Character {
	size_t index;
	char32_t value;
	float width;
};

bool eastAsian(char32_t c)
{
	return (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7af) ||
		(c >= 0xf900 && c <= 0xfaff) || (c >= 0x20000 && c <= 0x323af);
}

bool canSeparate(char32_t before, char32_t after)
{
	return before != 0x200d && after != 0x200d &&
		!(after >= 0x0300 && after <= 0x036f) && !(after >= 0xfe00 && after <= 0xfe0f) &&
		!(after >= 0x1f3fb && after <= 0x1f3ff);
}

bool lineBreak(char32_t before, char32_t after)
{
	if (before == ' ' || before == '-' || before == 0x200b) return true;
	return (eastAsian(before) || eastAsian(after)) &&
		std::u32string_view(U"（［｛〈《「『【〔〖〘〚").find(before) == std::u32string_view::npos &&
		std::u32string_view(U"、。，．！？；：）］｝〉》」』】〕〗〙〛").find(after) == std::u32string_view::npos;
}

}

TextLayout layoutText(std::string_view text, float width, WhiteSpace whitespace, bool breakWords, bool ellipsis,
	const std::function<float(char32_t)>& advance)
{
	TextLayout layout;
	layout.text = normalize(text, whitespace);
	const bool wrap = whitespace == WhiteSpace::Normal || whitespace == WhiteSpace::PreWrap || whitespace == WhiteSpace::PreLine;
	const bool collapse = whitespace == WhiteSpace::Normal || whitespace == WhiteSpace::PreLine;
	const bool preserveLines = whitespace == WhiteSpace::Pre || whitespace == WhiteSpace::PreWrap || whitespace == WhiteSpace::PreLine;
	const float limit = std::max(0.f, width);
	std::vector<Character> characters;
	const auto paragraph = [&](size_t first, size_t last) {
		characters.clear();
		const char* cursor = layout.text.data() + first;
		size_t remaining = last - first;
		while (remaining)
		{
			const auto index = size_t(cursor - layout.text.data());
			const auto value = char32_t(SDL_StepUTF8(&cursor, &remaining));
			characters.push_back({index, value, value == 0x200b ? 0.f : advance(value)});
		}
		const auto indexOf = [&](size_t i) { return i < characters.size() ? characters[i].index : last; };
		const auto append = [&](size_t start, size_t end, float measured, bool showEllipsis = false) {
			layout.lines.push_back({indexOf(start), indexOf(end) - indexOf(start), measured, showEllipsis});
			layout.width = std::max(layout.width, measured);
		};
		if (!wrap || characters.empty())
		{
			float measured = 0.f;
			for (const auto& character : characters) measured += character.width;
			if (!ellipsis || measured <= limit)
			{
				append(0, characters.size(), measured);
				return;
			}
			const float glyph = advance(U'…');
			const float mark = glyph > 0.f ? glyph : 3.f * advance(U'.');
			size_t end = 0;
			float fitted = 0.f;
			while (end < characters.size() && fitted + characters[end].width + mark <= limit)
				fitted += characters[end++].width;
			while (end > 0 && end < characters.size() && !canSeparate(characters[end - 1].value, characters[end].value))
				fitted -= characters[--end].width;
			append(0, end, fitted + mark, true);
			return;
		}

		for (size_t start = 0; start < characters.size();)
		{
			size_t end = start, lastBreak = start;
			float measured = 0.f, breakWidth = 0.f;
			for (; end < characters.size(); ++end)
			{
				const auto& current = characters[end];
				if (end > start && canSeparate(characters[end - 1].value, current.value))
				{
					if (lineBreak(characters[end - 1].value, current.value))
					{
						lastBreak = end;
						breakWidth = measured;
					}
					if ((!collapse || current.value != ' ') && measured + current.width > limit)
					{
						if (lastBreak > start) { end = lastBreak; measured = breakWidth; break; }
						if (breakWords) break;
					}
				}
				measured += current.width;
			}
			size_t visibleEnd = end;
			while (collapse && visibleEnd > start && characters[visibleEnd - 1].value == ' ')
				measured -= characters[--visibleEnd].width;
			append(start, visibleEnd, measured);
			start = end;
			while (collapse && start < characters.size() && characters[start].value == ' ') ++start;
		}
	};
	size_t start = 0;
	while (true)
	{
		const auto end = preserveLines ? layout.text.find('\n', start) : std::string::npos;
		paragraph(start, end == std::string::npos ? layout.text.size() : end);
		if (end == std::string::npos) break;
		start = end + 1;
	}
	return layout;
}

}
