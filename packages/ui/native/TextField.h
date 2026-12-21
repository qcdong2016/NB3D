#pragma once

#include "FontAtlas.h"
#include <memory>
#include <string>
#include <vector>

namespace NB3DUI {

class TextField {
public:
	TextField(FontAtlas& font, const std::string& family);
	~TextField();

	const std::string& value() const { return value_; }
	bool setValue(std::string_view value);
	bool insert(std::string_view value);
	bool key(SDL_Keycode key, SDL_Keymod modifiers);
	void point(float x, int fontSize, bool extend);

	int cursor() const;
	int selectionStart() const;
	int selectionEnd() const;
	std::string_view slice(int first, int last) const;
	int length() const { return int(offsets_.size()) - 1; }

private:
	struct Editor;
	std::unique_ptr<Editor> editor_;
	std::string value_;
	std::vector<size_t> offsets_{0};

	bool syncValue();
};

}
