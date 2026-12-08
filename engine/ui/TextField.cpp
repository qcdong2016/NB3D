#include "TextField.h"
#include <algorithm>
#include <utility>

namespace VibeUI {
namespace {

struct TextBuffer {
	FontAtlas& font;
	const std::string* family;
	std::u32string text;
	int fontSize{16};
	bool edited{};

	void erase(int first, int count)
	{
		text.erase(first, count);
		edited = true;
	}

	bool insert(int first, const char32_t* characters, int count)
	{
		text.insert(first, characters, count);
		edited = true;
		return true;
	}
};

#define STB_TEXTEDIT_CHARTYPE char32_t
#include <stb_textedit.h>

void layoutRow(StbTexteditRow* row, TextBuffer* field, int first)
{
	row->num_chars = int(field->text.size()) - first;
	row->x0 = 0;
	row->x1 = 0;
	for (int i = first; i < int(field->text.size()); ++i)
		row->x1 += field->font.width(field->text[i], field->fontSize, *field->family);
	row->ymin = 0;
	row->ymax = row->baseline_y_delta = field->fontSize * 1.25f;
}

#define STB_TEXTEDIT_STRING TextBuffer
#define STB_TEXTEDIT_STRINGLEN(field) int((field)->text.size())
#define STB_TEXTEDIT_LAYOUTROW(row, field, first) layoutRow(row, field, first)
#define STB_TEXTEDIT_GETWIDTH(field, first, index) (field)->font.width((field)->text[(first) + (index)], (field)->fontSize, *(field)->family)
#define STB_TEXTEDIT_GETCHAR(field, index) (field)->text[index]
#define STB_TEXTEDIT_DELETECHARS(field, first, count) (field)->erase(first, count)
#define STB_TEXTEDIT_INSERTCHARS(field, first, text, count) (field)->insert(first, text, count)
#define STB_TEXTEDIT_NEWLINE U'\n'
#define STB_TEXTEDIT_KEYTOTEXT(key) (-1)
#define STB_TEXTEDIT_IS_SPACE(ch) ((ch) == U' ' || (ch) == U'\t' || (ch) == U'\u3000')
#define STB_TEXTEDIT_K_SHIFT      0x100
#define STB_TEXTEDIT_K_LEFT       1
#define STB_TEXTEDIT_K_RIGHT      2
#define STB_TEXTEDIT_K_UP         3
#define STB_TEXTEDIT_K_DOWN       4
#define STB_TEXTEDIT_K_PGUP       5
#define STB_TEXTEDIT_K_PGDOWN     6
#define STB_TEXTEDIT_K_LINESTART  7
#define STB_TEXTEDIT_K_LINEEND    8
#define STB_TEXTEDIT_K_TEXTSTART  9
#define STB_TEXTEDIT_K_TEXTEND   10
#define STB_TEXTEDIT_K_DELETE    11
#define STB_TEXTEDIT_K_BACKSPACE 12
#define STB_TEXTEDIT_K_UNDO      13
#define STB_TEXTEDIT_K_REDO      14
#define STB_TEXTEDIT_K_WORDLEFT  15
#define STB_TEXTEDIT_K_WORDRIGHT 16
#define STB_TEXTEDIT_IMPLEMENTATION
#include <stb_textedit.h>

std::u32string decodeLine(std::string_view utf8)
{
	std::u32string result;
	const char* cursor = utf8.data();
	size_t remaining = utf8.size();
	while (remaining)
	{
		const Uint32 codepoint = SDL_StepUTF8(&cursor, &remaining);
		if (!codepoint || codepoint == '\r' || codepoint == '\n') break;
		result.push_back(char32_t(codepoint));
	}
	return result;
}

int editCommand(SDL_Keycode key, SDL_Keymod modifiers)
{
	const bool word = modifiers & (SDL_KMOD_CTRL | SDL_KMOD_ALT);
	switch (key)
	{
	case SDLK_LEFT: return word ? STB_TEXTEDIT_K_WORDLEFT : STB_TEXTEDIT_K_LEFT;
	case SDLK_RIGHT: return word ? STB_TEXTEDIT_K_WORDRIGHT : STB_TEXTEDIT_K_RIGHT;
	case SDLK_HOME: return STB_TEXTEDIT_K_LINESTART;
	case SDLK_END: return STB_TEXTEDIT_K_LINEEND;
	case SDLK_BACKSPACE: return STB_TEXTEDIT_K_BACKSPACE;
	case SDLK_DELETE: return STB_TEXTEDIT_K_DELETE;
	default: return 0;
	}
}

}

struct TextField::Editor {
	TextBuffer buffer;
	STB_TexteditState state{};

	Editor(FontAtlas& font, const std::string& family) : buffer{font, &family}
	{
		stb_textedit_initialize_state(&state, 1);
	}
};

TextField::TextField(FontAtlas& font, const std::string& family) : editor_(std::make_unique<Editor>(font, family)) {}
TextField::~TextField() = default;

int TextField::cursor() const { return editor_->state.cursor; }
int TextField::selectionStart() const
{
	const auto& state = editor_->state;
	return state.select_start == state.select_end ? state.cursor : std::min(state.select_start, state.select_end);
}

int TextField::selectionEnd() const
{
	const auto& state = editor_->state;
	return state.select_start == state.select_end ? state.cursor : std::max(state.select_start, state.select_end);
}

std::string_view TextField::slice(int first, int last) const
{
	return std::string_view(value_).substr(offsets_[first], offsets_[last] - offsets_[first]);
}

bool TextField::syncValue()
{
	auto& buffer = editor_->buffer;
	if (!std::exchange(buffer.edited, false)) return false;
	std::string updated;
	offsets_.resize(buffer.text.size() + 1);
	for (size_t i = 0; i < buffer.text.size(); ++i)
	{
		char bytes[4];
		const char* end = SDL_UCS4ToUTF8(buffer.text[i], bytes);
		offsets_[i] = updated.size();
		updated.append(bytes, size_t(end - bytes));
	}
	offsets_.back() = updated.size();
	if (updated == value_) return false;
	value_ = std::move(updated);
	return true;
}

bool TextField::setValue(std::string_view value)
{
	if (value == value_) return false;
	auto text = decodeLine(value);
	auto& buffer = editor_->buffer;
	if (text == buffer.text) return false;
	buffer.text = std::move(text);
	buffer.edited = true;
	auto& state = editor_->state;
	stb_textedit_initialize_state(&state, 1);
	state.cursor = state.select_start = state.select_end = int(buffer.text.size());
	return syncValue();
}

bool TextField::insert(std::string_view value)
{
	auto text = decodeLine(value);
	if (text.empty()) return false;
	auto& [buffer, state] = *editor_;
	const int first = selectionStart(), selected = selectionEnd() - first;
	if (selected)
	{
		// Record replacement in one undo step. stb_textedit_paste records deletion and insertion separately.
		stb_text_makeundo_replace(&buffer, &state, first, selected, int(text.size()));
		buffer.text.replace(first, selected, text);
		buffer.edited = true;
		state.cursor = state.select_start = state.select_end = first + int(text.size());
		state.has_preferred_x = 0;
	}
	else
		stb_textedit_paste(&buffer, &state, text.data(), int(text.size()));
	return syncValue();
}

bool TextField::key(SDL_Keycode key, SDL_Keymod modifiers)
{
	auto& [buffer, state] = *editor_;
	const bool shortcut = modifiers & (SDL_KMOD_CTRL | SDL_KMOD_GUI);
	const bool shift = modifiers & SDL_KMOD_SHIFT;
	if (shortcut)
	{
		switch (key)
		{
		case SDLK_A:
			state.select_start = 0;
			state.cursor = state.select_end = length();
			state.has_preferred_x = 0;
			return false;
		case SDLK_C:
		case SDLK_X:
			if (selectionStart() == selectionEnd()) return false;
			if (SDL_SetClipboardText(std::string(slice(selectionStart(), selectionEnd())).c_str()) && key == SDLK_X)
				stb_textedit_cut(&buffer, &state);
			return syncValue();
		case SDLK_V:
		{
			std::unique_ptr<char, decltype(&SDL_free)> clipboard(SDL_GetClipboardText(), SDL_free);
			return clipboard && insert(clipboard.get());
		}
		case SDLK_Z:
		case SDLK_Y:
			stb_textedit_key(&buffer, &state, key == SDLK_Y || shift ? STB_TEXTEDIT_K_REDO : STB_TEXTEDIT_K_UNDO);
			state.select_start = state.select_end = state.cursor;
			return syncValue();
		default: break;
		}
	}
	if (const int command = editCommand(key, modifiers))
		stb_textedit_key(&buffer, &state, command | (shift ? STB_TEXTEDIT_K_SHIFT : 0));
	return syncValue();
}

void TextField::point(float x, int fontSize, bool extend)
{
	auto& [buffer, state] = *editor_;
	buffer.fontSize = fontSize;
	if (extend) stb_textedit_drag(&buffer, &state, x, 0);
	else stb_textedit_click(&buffer, &state, x, 0);
}

}
