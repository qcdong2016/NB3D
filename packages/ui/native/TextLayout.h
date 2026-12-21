#pragma once
#include <functional>
#include <string>
#include <string_view>
#include <vector>

namespace NB3DUI {

enum class WhiteSpace { Legacy, Normal, NoWrap, Pre, PreWrap, PreLine };

struct TextLine {
	size_t start;
	size_t length;
	float width;
	bool ellipsis{};
};

struct TextLayout {
	std::string text;
	std::vector<TextLine> lines;
	float width{};
};

TextLayout layoutText(std::string_view text, float width, WhiteSpace whitespace, bool breakWords, bool ellipsis,
	const std::function<float(char32_t)>& advance);

}
