#pragma once

#include <SDL3/SDL.h>
#include <string_view>

namespace VibeUI {

enum class Overflow { Visible, Hidden, Clip, Auto, Scroll };
enum class ScrollAxis { None, X, Y };

Overflow parseOverflow(std::string_view value);

struct ScrollBar {
	SDL_FRect track{}, thumb{};
};

struct ScrollBox {
	Overflow x{Overflow::Visible}, y{Overflow::Visible};
	float left{}, top{};
	float clientWidth{}, clientHeight{};
	float width{}, height{};
	float barWidth{9.f};
	SDL_Color thumbColor{103, 109, 117, 255}, trackColor{20, 20, 20, 148};

	Overflow mode(ScrollAxis axis) const;
	bool clips(ScrollAxis axis) const;
	bool allowsInput(ScrollAxis axis) const;
	float offset(ScrollAxis axis) const;
	float range(ScrollAxis axis) const;
	bool move(float newLeft, float newTop);
	ScrollBar bar(ScrollAxis axis, const SDL_FRect& viewport) const;
};

}
