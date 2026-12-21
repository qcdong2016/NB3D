#include "ScrollBox.h"
#include <algorithm>
#include <limits>

namespace NB3DUI {
namespace {
constexpr float minThumb = 20.f;

bool permitsScroll(Overflow mode)
{
	return mode == Overflow::Auto || mode == Overflow::Scroll || mode == Overflow::Hidden;
}
}

Overflow parseOverflow(std::string_view value)
{
	if (value == "auto") return Overflow::Auto;
	if (value == "scroll") return Overflow::Scroll;
	if (value == "hidden") return Overflow::Hidden;
	if (value == "clip") return Overflow::Clip;
	return Overflow::Visible;
}

Overflow ScrollBox::mode(ScrollAxis axis) const
{
	const auto value = axis == ScrollAxis::X ? x : y;
	const auto other = axis == ScrollAxis::X ? y : x;
	if (permitsScroll(other))
	{
		if (value == Overflow::Visible) return Overflow::Auto;
		if (value == Overflow::Clip) return Overflow::Hidden;
	}
	return value;
}

bool ScrollBox::clips(ScrollAxis axis) const { return mode(axis) != Overflow::Visible; }

bool ScrollBox::allowsInput(ScrollAxis axis) const
{
	const auto value = mode(axis);
	return value == Overflow::Auto || value == Overflow::Scroll;
}

float ScrollBox::offset(ScrollAxis axis) const { return axis == ScrollAxis::X ? left : top; }

float ScrollBox::range(ScrollAxis axis) const
{
	if (!permitsScroll(mode(axis))) return 0.f;
	const float content = axis == ScrollAxis::X ? width : height;
	const float viewport = axis == ScrollAxis::X ? clientWidth : clientHeight;
	const float excess = content - viewport;
	const float roundingError = 4.f * std::numeric_limits<float>::epsilon() * std::max(content, viewport);
	return excess > roundingError ? excess : 0.f;
}

bool ScrollBox::move(float newLeft, float newTop)
{
	newLeft = std::clamp(newLeft, 0.f, range(ScrollAxis::X));
	newTop = std::clamp(newTop, 0.f, range(ScrollAxis::Y));
	if (newLeft == left && newTop == top) return false;
	left = newLeft;
	top = newTop;
	return true;
}

ScrollBar ScrollBox::bar(ScrollAxis axis, const SDL_FRect& viewport) const
{
	const auto visible = [&](ScrollAxis a) {
		const auto value = mode(a);
		return value == Overflow::Scroll || (value == Overflow::Auto && range(a) > 0);
	};
	if (!barWidth || !visible(axis) || viewport.w <= 0 || viewport.h <= 0) return {};
	const bool horizontal = axis == ScrollAxis::X;
	const float size = horizontal ? viewport.w : viewport.h;
	const float breadth = std::min(barWidth, horizontal ? viewport.h : viewport.w);
	const float travel = std::max(0.f, size - (visible(horizontal ? ScrollAxis::Y : ScrollAxis::X) ? barWidth : 0.f));
	if (!travel) return {};
	const float maximum = range(axis);
	const float thumbSize = std::clamp(travel * size / (size + maximum), std::min(minThumb, travel), travel);
	const float start = maximum > 0 ? (travel - thumbSize) * offset(axis) / maximum : 0.f;
	if (horizontal)
	{
		const SDL_FRect track{viewport.x, viewport.y + viewport.h - breadth, travel, breadth};
		return {track, {track.x + start, track.y, thumbSize, breadth}};
	}
	const SDL_FRect track{viewport.x + viewport.w - breadth, viewport.y, breadth, travel};
	return {track, {track.x, track.y + start, breadth, thumbSize}};
}

}
