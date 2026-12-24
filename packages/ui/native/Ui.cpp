#include "Ui.h"
#include "TextField.h"
#include "Ktx2.h"
#include <SDL3/SDL.h>
#include <SDL3_image/SDL_image.h>
#include <algorithm>
#include <cmath>
#include <cctype>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <limits>
#include <sstream>

namespace NB3DUI {
namespace {

constexpr SDL_Color placeholderColor{155, 155, 155, 255};

YGConfigConstRef layoutConfig()
{
	static const auto config = [] {
		std::unique_ptr<YGConfig, decltype(&YGConfigFree)> result(YGConfigNew(), YGConfigFree);
		// Keep logical geometry independent of window position. The GPU and font atlas handle physical pixels.
		YGConfigSetPointScaleFactor(result.get(), 0.f);
		return result;
	}();
	return config.get();
}

bool isLeaf(Kind kind) { return kind == Kind::Text || kind == Kind::Input; }

TextLayout layoutNodeText(const Node& node, float width, bool ellipsis = false)
{
	return layoutText(node.text, width, node.whiteSpace, node.breakWords, ellipsis,
		[&](char32_t codepoint) { return node.font.width(codepoint, node.fontSize, node.fontFamily); });
}

YGSize measure(YGNodeConstRef layout, float width, YGMeasureMode widthMode,
	float height, YGMeasureMode heightMode)
{
	auto& node = *static_cast<Node*>(YGNodeGetContext(layout));
	const auto& text = node.kind == Kind::Text ? node.text
		: node.input->value().empty() ? node.placeholder : node.input->value();
	float natural, heightNeeded = node.fontSize * 1.25f;
	if (node.kind == Kind::Text && node.whiteSpace != WhiteSpace::Legacy)
	{
		const auto lines = layoutNodeText(node, widthMode == YGMeasureModeUndefined
			? std::numeric_limits<float>::infinity() : width);
		natural = lines.width;
		heightNeeded *= float(lines.lines.size());
	}
	else natural = node.font.width(text, node.fontSize, node.fontFamily);
	return {
		widthMode == YGMeasureModeExactly ? width :
			widthMode == YGMeasureModeAtMost ? std::min(width, natural) : natural,
		heightMode == YGMeasureModeExactly ? height :
			heightMode == YGMeasureModeAtMost ? std::min(height, heightNeeded) : heightNeeded
	};
}

bool isHexColor(std::string_view value)
{
	return (value.size() == 7 || value.size() == 9) && value.front() == '#' &&
		value.find_first_not_of("0123456789abcdefABCDEF", 1) == std::string_view::npos;
}

SDL_Color parseColor(std::string_view value)
{
	if (!isHexColor(value)) return {};
	const std::string digits(value.substr(1));
	char* end;
	const auto number = std::strtoul(digits.c_str(), &end, 16);
	if (value.front() != '#' || *end) return {};
	const auto rgba = value.size() == 7 ? (number << 8) | 255 : number;
	return {Uint8(rgba >> 24), Uint8(rgba >> 16), Uint8(rgba >> 8), Uint8(rgba)};
}

SDL_FRect bounds(const Node& node, float x, float y)
{
	return {x + YGNodeLayoutGetLeft(node.layout), y + YGNodeLayoutGetTop(node.layout),
		YGNodeLayoutGetWidth(node.layout), YGNodeLayoutGetHeight(node.layout)};
}

SDL_FRect absoluteBounds(const Node& node)
{
	auto rect = bounds(node, 0, 0);
	for (auto* parent = node.parent; parent; parent = parent->parent)
	{
		rect.x += YGNodeLayoutGetLeft(parent->layout) - parent->scroll.left;
		rect.y += YGNodeLayoutGetTop(parent->layout) - parent->scroll.top;
	}
	return rect;
}

float border(const Node& node, YGEdge edge) { return YGNodeLayoutGetBorder(node.layout, edge); }

SDL_FRect scrollViewport(const Node& node, const SDL_FRect& rect)
{
	return {rect.x + border(node, YGEdgeLeft), rect.y + border(node, YGEdgeTop),
		node.scroll.clientWidth, node.scroll.clientHeight};
}

bool clipChildren(const Node& node, const SDL_FRect& viewport, const SDL_FRect& clip, SDL_FRect& result)
{
	auto bounds = clip;
	if (node.scroll.clips(ScrollAxis::X)) { bounds.x = viewport.x; bounds.w = viewport.w; }
	if (node.scroll.clips(ScrollAxis::Y)) { bounds.y = viewport.y; bounds.h = viewport.h; }
	return SDL_GetRectIntersectionFloat(&clip, &bounds, &result);
}

bool contains(const SDL_FRect& rect, float x, float y)
{
	return x >= rect.x && y >= rect.y && x < rect.x + rect.w && y < rect.y + rect.h;
}

SDL_FRect textClip(const Node& node, const SDL_FRect& rect)
{
	const float inset = YGNodeLayoutGetPadding(node.layout, YGEdgeLeft) + YGNodeLayoutGetBorder(node.layout, YGEdgeLeft);
	// Keep logical bounds fractional until the painter rounds the physical pixel edges.
	return {rect.x + inset, rect.y, std::max(0.f, rect.w - 2 * inset), rect.h};
}

void pointInput(Node& node, float mouseX, bool extend)
{
	const auto clip = textClip(node, absoluteBounds(node));
	node.input->point(mouseX - clip.x + node.inputScroll, node.fontSize, extend);
}

YGAlign align(std::string_view value, YGAlign fallback)
{
	if (value == "flex-start") return YGAlignFlexStart;
	if (value == "flex-end") return YGAlignFlexEnd;
	if (value == "center") return YGAlignCenter;
	if (value == "stretch") return YGAlignStretch;
	if (value == "baseline") return YGAlignBaseline;
	return fallback;
}

YGJustify justify(std::string_view value)
{
	if (value == "center") return YGJustifyCenter;
	if (value == "flex-end") return YGJustifyFlexEnd;
	if (value == "space-between") return YGJustifySpaceBetween;
	if (value == "space-around") return YGJustifySpaceAround;
	if (value == "space-evenly") return YGJustifySpaceEvenly;
	return YGJustifyFlexStart;
}

int cornerDetail(float radius, float scale)
{
	// Keep the arc error below roughly a quarter of a physical pixel.
	return int(std::clamp(std::ceil(std::sqrt(std::max(0.f, radius * scale)) * 1.12f), 3.f, 32.f));
}
constexpr float pi = 3.14159265f;
constexpr float halfPi = pi * 0.5f;

PaintVertex paintVertex(float x, float y, SDL_Color color)
{
	return {x, y, 0.f, 0.f, color};
}

void addTriangle(std::vector<PaintVertex>& out, PaintVertex a, PaintVertex b, PaintVertex c)
{
	out.push_back(a);
	out.push_back(b);
	out.push_back(c);
}

void addQuad(std::vector<PaintVertex>& out, float x, float y, float w, float h, SDL_Color color)
{
	if (w <= 0.f || h <= 0.f || !color.a) return;
	const auto a = paintVertex(x, y, color);
	const auto b = paintVertex(x + w, y, color);
	const auto c = paintVertex(x, y + h, color);
	const auto d = paintVertex(x + w, y + h, color);
	addTriangle(out, a, b, c);
	addTriangle(out, c, b, d);
}

void addBand(std::vector<PaintVertex>& out, float x0, float y0, float x1, float y1, float x2, float y2, float x3, float y3,
	SDL_Color c0, SDL_Color c1, SDL_Color c2, SDL_Color c3)
{
	if (!c0.a && !c1.a && !c2.a && !c3.a) return;
	addTriangle(out, paintVertex(x0, y0, c0), paintVertex(x1, y1, c1), paintVertex(x2, y2, c2));
	addTriangle(out, paintVertex(x0, y0, c0), paintVertex(x2, y2, c2), paintVertex(x3, y3, c3));
}

// Normalized points use a bottom-left origin. Feather the stroke along its normal
// so that even very steep segments stay one physical pixel wide at the edge.
void addGraph(std::vector<PaintVertex>& out, const Node& node, float w, float h, float scale)
{
	const auto stroke = node.graphStroke;
	const auto fill = node.graphFill;
	SDL_Color clear = stroke;
	clear.a = 0;
	const float feather = 1.f / std::max(1.f, scale);
	for (size_t i = 1; i < node.graph.size(); ++i)
	{
		const auto a = node.graph[i - 1], b = node.graph[i];
		const float x = a.x*w, y = (1-a.y)*h, u = b.x*w, v = (1-b.y)*h;
		const float length = std::hypot(u-x, v-y);
		if (length < 0.001f) continue;
		addBand(out, x, y, u, v, u, h, x, h, fill, fill, fill, fill);
		const float nx = (y-v)/length, ny = (u-x)/length;
		auto band = [&](float from, float to, SDL_Color c, SDL_Color d) {
			addBand(out, x+nx*from, y+ny*from, u+nx*from, v+ny*from,
				u+nx*to, v+ny*to, x+nx*to, y+ny*to, c, c, d, d);
		};
		const float half = 1.f - feather*0.5f;
		band(-half-feather, -half, clear, stroke);
		band(-half, half, stroke, stroke);
		band(half, half+feather, stroke, clear);
	}
}

SDL_FPoint arcPoint(float cx, float cy, float radius, float angle)
{
	return {cx + std::cos(angle) * radius, cy + std::sin(angle) * radius};
}

void fillRounded(std::vector<PaintVertex>& out, float x, float y, float w, float h, float radius, SDL_Color color, int detail)
{
	if (w <= 0.f || h <= 0.f || !color.a) return;
	radius = std::min(radius, std::min(w, h) * 0.5f);
	if (radius <= 0.f)
	{
		addQuad(out, x, y, w, h, color);
		return;
	}
	addQuad(out, x + radius, y + radius, w - 2.f * radius, h - 2.f * radius, color);
	addQuad(out, x + radius, y, w - 2.f * radius, radius, color);
	addQuad(out, x + radius, y + h - radius, w - 2.f * radius, radius, color);
	addQuad(out, x, y + radius, radius, h - 2.f * radius, color);
	addQuad(out, x + w - radius, y + radius, radius, h - 2.f * radius, color);
	const SDL_FPoint centers[4] = {
		{x + radius, y + radius},
		{x + w - radius, y + radius},
		{x + w - radius, y + h - radius},
		{x + radius, y + h - radius},
	};
	const float angles[4] = {pi, pi + halfPi, 0.f, halfPi};
	for (int corner = 0; corner < 4; ++corner)
	{
		const auto center = centers[corner];
		for (int step = 0; step < detail; ++step)
		{
			const float t0 = angles[corner] + halfPi * float(step) / detail;
			const float t1 = angles[corner] + halfPi * float(step + 1) / detail;
			const auto p0 = arcPoint(center.x, center.y, radius, t0);
			const auto p1 = arcPoint(center.x, center.y, radius, t1);
			addTriangle(out, paintVertex(center.x, center.y, color), paintVertex(p0.x, p0.y, color), paintVertex(p1.x, p1.y, color));
		}
	}
}

void addRing(std::vector<PaintVertex>& out, float ox, float oy, float ow, float oh, float outerRadius,
	float ix, float iy, float iw, float ih, float innerRadius, SDL_Color outer, SDL_Color inner, int detail)
{
	if (ow <= 0.f || oh <= 0.f || iw <= 0.f || ih <= 0.f) return;
	if (!outer.a && !inner.a) return;
	outerRadius = std::min(outerRadius, std::min(ow, oh) * 0.5f);
	innerRadius = std::max(0.f, std::min(innerRadius, std::min(iw, ih) * 0.5f));
	if (outerRadius <= 0.f && innerRadius <= 0.f)
	{
		const float top = iy - oy, bottom = (oy + oh) - (iy + ih), left = ix - ox, right = (ox + ow) - (ix + iw);
		addBand(out, ox, oy, ox + ow, oy, ox + ow, oy + top, ox, oy + top, outer, outer, inner, inner);
		addBand(out, ox, iy + ih, ox + ow, iy + ih, ox + ow, oy + oh, ox, oy + oh, inner, inner, outer, outer);
		addBand(out, ox, iy, ox + left, iy, ox + left, iy + ih, ox, iy + ih, outer, inner, inner, outer);
		addBand(out, ix + iw, iy, ox + ow, iy, ox + ow, iy + ih, ix + iw, iy + ih, inner, outer, outer, inner);
		return;
	}
	const float orx = outerRadius, irx = innerRadius;
	addBand(out, ox + orx, oy, ox + ow - orx, oy, ix + iw - irx, iy, ix + irx, iy, outer, outer, inner, inner);
	addBand(out, ix + iw - irx, iy + ih, ox + ow - orx, oy + oh, ox + orx, oy + oh, ix + irx, iy + ih, inner, outer, outer, inner);
	addBand(out, ox, oy + orx, ix, iy + irx, ix, iy + ih - irx, ox, oy + oh - orx, outer, inner, inner, outer);
	addBand(out, ix + iw, iy + irx, ox + ow, oy + orx, ox + ow, oy + oh - orx, ix + iw, iy + ih - irx, inner, outer, outer, inner);
	const SDL_FPoint outerCenters[4] = {
		{ox + orx, oy + orx}, {ox + ow - orx, oy + orx}, {ox + ow - orx, oy + oh - orx}, {ox + orx, oy + oh - orx},
	};
	const SDL_FPoint innerCenters[4] = {
		{ix + irx, iy + irx}, {ix + iw - irx, iy + irx}, {ix + iw - irx, iy + ih - irx}, {ix + irx, iy + ih - irx},
	};
	const float angles[4] = {pi, pi + halfPi, 0.f, halfPi};
	for (int corner = 0; corner < 4; ++corner)
	{
		for (int step = 0; step < detail; ++step)
		{
			const float t0 = angles[corner] + halfPi * float(step) / detail;
			const float t1 = angles[corner] + halfPi * float(step + 1) / detail;
			const auto o0 = arcPoint(outerCenters[corner].x, outerCenters[corner].y, orx, t0);
			const auto o1 = arcPoint(outerCenters[corner].x, outerCenters[corner].y, orx, t1);
			const auto i0 = arcPoint(innerCenters[corner].x, innerCenters[corner].y, irx, t0);
			const auto i1 = arcPoint(innerCenters[corner].x, innerCenters[corner].y, irx, t1);
			addBand(out, o0.x, o0.y, o1.x, o1.y, i1.x, i1.y, i0.x, i0.y, outer, outer, inner, inner);
		}
	}
}

bool hasShadow(const Node& node)
{
	return node.shadow.a && (node.shadowSize > 0.f || node.shadowX || node.shadowY);
}

void noteShadow(Node* node)
{
	for (; node && !node->subtreeHasShadow; node = node->parent)
		node->subtreeHasShadow = true;
}

float edgeFeather(const Node& node, float scale)
{
	return node.radius > 0.f && (node.background.a || (node.borderWidth > 0.f && node.border.a))
		? 0.8f / scale : 0.f;
}

SDL_FRect paintBounds(const Node& node, const SDL_FRect& rect, float scale)
{
	const float fringe = edgeFeather(node, scale);
	const bool shadow = hasShadow(node);
	const float x0 = shadow ? std::min(-fringe, node.shadowX - node.shadowSize) : -fringe;
	const float y0 = shadow ? std::min(-fringe, node.shadowY - node.shadowSize) : -fringe;
	const float x1 = rect.w + (shadow ? std::max(fringe, node.shadowX + node.shadowSize) : fringe);
	const float y1 = rect.h + (shadow ? std::max(fringe, node.shadowY + node.shadowSize) : fringe);
	return {rect.x + x0, rect.y + y0, x1 - x0, y1 - y0};
}

bool shadowLength(const char*& cursor, float& value)
{
	while (std::isspace(static_cast<unsigned char>(*cursor))) ++cursor;
	char* end;
	value = std::strtof(cursor, &end);
	if (end == cursor || !std::isfinite(value) || std::abs(value) > 1'000'000.f) return false;
	if (std::strncmp(end, "px", 2) == 0) end += 2;
	if (!std::isspace(static_cast<unsigned char>(*end))) return false;
	cursor = end;
	return true;
}


}

Node::Node(Kind kind, int id, FontAtlas& font, StyleSheet& styles, std::string_view tag)
	: kind(kind), id(id), layout(YGNodeNewWithConfig(layoutConfig())), font(font), styles(styles), tag(tag)
{
	YGNodeSetContext(layout, this);
		if (kind == Kind::Input) input = std::make_unique<TextField>(font, fontFamily);
		if (isLeaf(kind)) YGNodeSetMeasureFunc(layout, measure);
		draw = std::make_unique<DrawCache>();
}

Node::~Node()
{
	if (draw && draw->gpu) font.painter().releaseMesh(draw->gpu);
	YGNodeRemoveAllChildren(layout);
	for (const auto& child : children) child->parent = nullptr;
	YGNodeFree(layout);
}

void Node::insert(const std::shared_ptr<Node>& child, const std::shared_ptr<Node>& before)
{
	if (child == before) return;
	const bool moved = child->parent != this;
	if (child->parent) child->parent->unlink(child);
	auto position = before ? std::find(children.begin(), children.end(), before) : children.end();
	YGNodeInsertChild(layout, child->layout, size_t(position - children.begin()));
	children.insert(position, child);
	child->parent = this;
	if (child->subtreeHasShadow) noteShadow(this);
	if (moved) styles.restyle(*child, true);
}

void Node::remove(const std::shared_ptr<Node>& child)
{
	if (child->parent != this) return;
	unlink(child);
	styles.restyle(*child, true);
}

void Node::unlink(const std::shared_ptr<Node>& child)
{
	auto position = std::find(children.begin(), children.end(), child);
	if (position == children.end()) return;
	YGNodeRemoveChild(layout, child->layout);
	child->parent = nullptr;
	children.erase(position);
}

const std::string* Node::attribute(std::string_view name) const
{
	const auto it = std::find_if(attributes_.begin(), attributes_.end(),
		[name](const auto& attribute) { return attribute.first == name; });
	return it == attributes_.end() ? nullptr : &it->second;
}

void Node::setAttribute(std::string_view name, std::string_view value)
{
	const auto it = std::find_if(attributes_.begin(), attributes_.end(),
		[name](const auto& attribute) { return attribute.first == name; });
	if (it == attributes_.end()) attributes_.emplace_back(name, value);
	else it->second = value;
	applyAttribute(name, value);
}

void Node::removeAttribute(std::string_view name)
{
	const auto erased = std::erase_if(attributes_, [name](const auto& attribute) { return attribute.first == name; });
	if (erased) applyAttribute(name, {});
}

void Node::applyAttribute(std::string_view name, std::string_view value)
{
	if (name == "id")
	{
		if (styleId == value) return;
		styleId = value;
		styles.selectorChanged(*this);
	}
	else if (name == "class")
	{
		constexpr std::string_view spaces = " \t\n\r\f";
		std::vector<std::string> classes;
		while (!value.empty())
		{
			const auto start = value.find_first_not_of(spaces);
			if (start == std::string_view::npos) break;
			value.remove_prefix(start);
			const auto end = value.find_first_of(spaces);
			classes.emplace_back(value.substr(0, end));
			if (end == std::string_view::npos) break;
			value.remove_prefix(end);
		}
		std::sort(classes.begin(), classes.end());
		classes.erase(std::unique(classes.begin(), classes.end()), classes.end());
		if (classes == styleClasses) return;
		styleClasses = std::move(classes);
		styles.selectorChanged(*this);
	}
	else if (name == "style") styles.setInline(*this, value);
	else if (name == "disabled")
	{
		disabled = attribute("disabled") != nullptr;
		setStyleState(StyleState::Disabled, disabled);
	}
	else if (name == "value" || name == "placeholder" || name == "text") set(name, value);
}

void Node::setStyleProperty(std::string_view name, std::string_view value)
{
	styles.setInlineProperty(*this, name, value);
}

void Node::setStyleState(StyleState state, bool active)
{
	const auto mask = unsigned(state);
	if (active == bool(styleStates & mask)) return;
	styleStates ^= mask;
	styles.selectorChanged(*this);
}

void Node::set(std::string_view name, std::string_view value)
{
	std::string string(value);
	char* end;
	float number = std::strtof(string.c_str(), &end);
	const bool percentage = end != string.c_str() && std::string_view(end) == "%";
	if (!std::isfinite(number) || (std::string_view(end) != "" &&
	    std::string_view(end) != "px" && !percentage))
		number = 0;

	if (name == "text" || name == "value" || name == "placeholder" || name == "font-size" || name == "font-family")
	{
		if (name == "text") text = value;
		if (name == "value" && (!input || !input->setValue(value))) return;
		if (name == "placeholder") placeholder = value;
		if (name == "font-size") fontSize = value.empty() ? 16 : int(std::clamp(number, 8.f, 128.f));
		if (name == "font-family") fontFamily = value;
		if (isLeaf(kind)) YGNodeMarkDirty(layout);
		if (draw) draw->text = true;
	}
	else if (name == "white-space" || name == "overflow-wrap")
	{
		if (name == "white-space")
			whiteSpace = value == "normal" ? WhiteSpace::Normal : value == "nowrap" ? WhiteSpace::NoWrap
				: value == "pre" ? WhiteSpace::Pre : value == "pre-wrap" ? WhiteSpace::PreWrap
				: value == "pre-line" ? WhiteSpace::PreLine : WhiteSpace::Legacy;
		else breakWords = value == "anywhere" || value == "break-word";
		if (kind == Kind::Text)
		{
			YGNodeMarkDirty(layout);
			if (draw) draw->text = true;
		}
	}
	else if (name == "text-overflow") textEllipsis = value == "ellipsis";
	else if (name == "pointer-events") pointerSurface = value == "auto";
		else if (name == "scrollbar-width")
		{
			scroll.barWidth = value == "none" ? 0.f : value == "thin" ? 5.f : 9.f;
			if (draw) draw->barsDirty = true;
		}
	else if (name == "scrollbar-color")
	{
		const ScrollBox defaults;
		scroll.thumbColor = defaults.thumbColor;
		scroll.trackColor = defaults.trackColor;
		constexpr std::string_view whitespace = " \t\r\n\f";
		const auto split = value.find_first_of(whitespace);
		if (split != std::string_view::npos)
		{
			const auto thumb = value.substr(0, split);
			const auto start = value.find_first_not_of(whitespace, split);
			if (start != std::string_view::npos)
			{
				const auto track = value.substr(start);
				if (isHexColor(thumb) && isHexColor(track))
				{
					scroll.thumbColor = parseColor(thumb);
					scroll.trackColor = parseColor(track);
				}
			}
		}
		if (draw) draw->barsDirty = true;
	}
	else if (name == "overflow-x" || name == "overflow-y")
	{
		(name == "overflow-x" ? scroll.x : scroll.y) = parseOverflow(value);
		const bool scrolling = scroll.allowsInput(ScrollAxis::X) || scroll.allowsInput(ScrollAxis::Y);
		const bool clipping = scroll.clips(ScrollAxis::X) || scroll.clips(ScrollAxis::Y);
		YGNodeStyleSetOverflow(layout, scrolling ? YGOverflowScroll : clipping ? YGOverflowHidden : YGOverflowVisible);
		auto* root = this;
		while (root->parent) root = root->parent;
			root->scrollLayoutDirty = true;
			if (draw) draw->barsDirty = true;
	}
		else if (name == "color")
		{
			color = value.empty() ? SDL_Color{235, 239, 248, 255} : parseColor(value);
			if (draw) draw->text = true;
		}
		else if (name == "background-color")
		{
			background = parseColor(value);
			if (draw) draw->shape = true;
		}
		else if (name == "background-gradient")
		{
			gradient.clear();
			std::istringstream stream{std::string(value)};
			std::string direction, stop;
			stream >> direction;
			verticalGradient = direction == "vertical";
			if (verticalGradient || direction == "horizontal")
			{
				while (stream >> stop)
				{
					if (!isHexColor(stop))
					{
						gradient.clear();
						break;
					}
					gradient.push_back(parseColor(stop));
				}
			}
			if (draw) draw->shape = true;
		}
		else if (name == "background-graph")
		{
			graph.clear();
			std::istringstream stream{std::string(value)};
			std::string stroke, fill;
			if (stream >> stroke >> fill && isHexColor(stroke) && isHexColor(fill))
			{
				graphStroke = parseColor(stroke);
				graphFill = parseColor(fill);
				SDL_FPoint point;
				while (stream >> point.x >> point.y)
				{
					if (!(point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1) ||
						(!graph.empty() && point.x < graph.back().x))
					{
						graph.clear();
						break;
					}
					graph.push_back(point);
				}
			}
			if (draw) draw->shape = true;
		}
		else if (name == "border-color")
		{
			border = parseColor(value);
			if (draw) draw->shape = true;
		}
		else if (name == "border-width")
		{
			borderWidth = std::max(0.f, number);
			YGNodeStyleSetBorder(layout, YGEdgeAll, borderWidth);
			if (draw) draw->shape = draw->text = draw->barsDirty = true;
		}
		else if (name == "border-radius")
		{
			radius = percentage ? 0.f : std::max(0.f, number);
			if (draw) draw->shape = true;
		}
		else if (name == "box-shadow")
		{
			shadowX = shadowY = shadowSize = 0.f;
			shadow = {};
			const char* cursor = string.c_str();
			float x, y, blur;
			if (shadowLength(cursor, x) && shadowLength(cursor, y) && shadowLength(cursor, blur) && blur >= 0.f)
			{
				while (std::isspace(static_cast<unsigned char>(*cursor))) ++cursor;
				if (const auto color = parseColor(cursor); color.a)
				{
					shadowX = x;
					shadowY = y;
					shadowSize = blur;
					shadow = color;
					if (hasShadow(*this)) noteShadow(this);
				}
			}
			if (draw) draw->shape = true;
		}
	else if (name == "width")
	{
		if (percentage) YGNodeStyleSetWidthPercent(layout, number);
		else if (value.empty() || value == "auto") YGNodeStyleSetWidthAuto(layout);
		else YGNodeStyleSetWidth(layout, number);
	}
	else if (name == "height")
	{
		if (percentage) YGNodeStyleSetHeightPercent(layout, number);
		else if (value.empty() || value == "auto") YGNodeStyleSetHeightAuto(layout);
		else YGNodeStyleSetHeight(layout, number);
	}
	else if (name == "max-width")
	{
		if (percentage) YGNodeStyleSetMaxWidthPercent(layout, number);
		else YGNodeStyleSetMaxWidth(layout, value.empty() || value == "none" ? YGUndefined : number);
	}
	else if (name == "max-height")
	{
		if (percentage) YGNodeStyleSetMaxHeightPercent(layout, number);
		else YGNodeStyleSetMaxHeight(layout, value.empty() || value == "none" ? YGUndefined : number);
	}
	else if (name == "position")
		YGNodeStyleSetPositionType(layout, value == "absolute" ? YGPositionTypeAbsolute
			: value == "relative" ? YGPositionTypeRelative : YGPositionTypeStatic);
	else if (name == "left" || name == "top")
	{
		const auto edge = name == "left" ? YGEdgeLeft : YGEdgeTop;
		if (percentage) YGNodeStyleSetPositionPercent(layout, edge, number);
		else YGNodeStyleSetPosition(layout, edge, value.empty() || value == "auto" ? YGUndefined : number);
	}
	else if (name == "min-height")
	{
		if (percentage) YGNodeStyleSetMinHeightPercent(layout, number);
		else YGNodeStyleSetMinHeight(layout, value.empty() ? YGUndefined : number);
	}
		else if (name == "padding")
		{
			YGNodeStyleSetPadding(layout, YGEdgeAll, number);
			if (draw) draw->text = true;
		}
	else if (name == "margin") YGNodeStyleSetMargin(layout, YGEdgeAll, number);
	else if (name == "gap") YGNodeStyleSetGap(layout, YGGutterAll, number);
	else if (name == "flex-grow") YGNodeStyleSetFlexGrow(layout, number);
	else if (name == "flex-shrink") YGNodeStyleSetFlexShrink(layout, number);
	else if (name == "flex-direction")
		YGNodeStyleSetFlexDirection(layout, value == "row" ? YGFlexDirectionRow : YGFlexDirectionColumn);
	else if (name == "flex-wrap")
		YGNodeStyleSetFlexWrap(layout, value == "wrap" ? YGWrapWrap : value == "wrap-reverse" ? YGWrapWrapReverse : YGWrapNoWrap);
	else if (name == "align-items") YGNodeStyleSetAlignItems(layout, align(value, YGAlignStretch));
	else if (name == "align-self") YGNodeStyleSetAlignSelf(layout, align(value, YGAlignAuto));
	else if (name == "justify-content") YGNodeStyleSetJustifyContent(layout, justify(value));
	else if (name == "display")
		YGNodeStyleSetDisplay(layout, value == "none" ? YGDisplayNone : YGDisplayFlex);
}

Ui::Ui(SDL_Window* window, SDL_GPUDevice* device)
	: window_(window), painter_(device), font_(painter_)
{
	root = create(Kind::Box, "body");
}

Ui::~Ui()
{
	if (pointerCapture_ || scrollDragAxis_ != ScrollAxis::None) SDL_CaptureMouse(false);
	if (const auto focused = focused_.lock(); focused && focused->input) SDL_StopTextInput(window_);
	pointerCapture_.reset();
	root.reset();
	for (const auto& entry : imageTextures_) painter_.release(entry.second);
}

namespace {
constexpr int maxPreviewSize = 256;

// Project previews read an existing artifact. Ordinary UI images bypass asset import.
SDL_Surface* loadTexturePreview(const std::string& path, bool baseLevel)
{
	size_t size = 0;
	std::unique_ptr<void, decltype(&SDL_free)> file(SDL_LoadFile(path.c_str(), &size), SDL_free);
	if (!file) return nullptr;
	const auto image = Ktx2::parse({static_cast<const uint8_t*>(file.get()), size});
	if (image.levels.empty()) return nullptr;
	size_t index = 0;
	while (!baseLevel && index + 1 < image.levels.size() &&
		std::max(image.levels[index].width, image.levels[index].height) > maxPreviewSize) ++index;
	const auto& level = image.levels[index];
	const bool hdr = level.format == Ktx2::Format::RGBA16F;
	auto* surface = SDL_CreateSurface(int(level.width), int(level.height), hdr ? SDL_PIXELFORMAT_RGBA64_FLOAT : SDL_PIXELFORMAT_RGBA32);
	if (!surface) return nullptr;
	if (surface->pitch != surface->w * (hdr ? 8 : 4) ||
		!Ktx2::decompressRgba(level, {static_cast<Uint8*>(surface->pixels), level.rgbaSize()}))
	{
		SDL_DestroySurface(surface);
		return nullptr;
	}
	if (hdr)
	{
		auto* preview = SDL_ConvertSurface(surface, SDL_PIXELFORMAT_RGBA32);
		SDL_DestroySurface(surface);
		return preview;
	}
	return surface;
}

SDL_Surface* loadUiImage(const std::string& path)
{
	if (!path.ends_with(".svg")) return IMG_Load(path.c_str());
	auto* stream = SDL_IOFromFile(path.c_str(), "rb");
	if (!stream) return nullptr;
	auto* surface = IMG_LoadSizedSVG_IO(stream, 32, 32);
	SDL_CloseIO(stream);
	return surface;
}
}

SDL_GPUTexture* Ui::imageTexture(const std::string& path, bool baseLevel)
{
	if (auto cached = imageTextures_.find(path); cached != imageTextures_.end()) return cached->second;
	using Surface = std::unique_ptr<SDL_Surface, decltype(&SDL_DestroySurface)>;
	Surface surface(path.ends_with(".ktx2") ? loadTexturePreview(path, baseLevel) : loadUiImage(path), SDL_DestroySurface);
	if (!surface) return nullptr;
	const int extent = std::max(surface->w, surface->h);
	if (extent > maxPreviewSize)
	{
		const int width = std::max(1, int(int64_t(surface->w) * maxPreviewSize / extent));
		const int height = std::max(1, int(int64_t(surface->h) * maxPreviewSize / extent));
		surface.reset(SDL_ScaleSurface(surface.get(), width, height, SDL_SCALEMODE_LINEAR));
		if (!surface) return nullptr;
	}
	if (surface->format != SDL_PIXELFORMAT_RGBA32)
		surface.reset(SDL_ConvertSurface(surface.get(), SDL_PIXELFORMAT_RGBA32));
	if (!surface || surface->pitch != surface->w * 4) return nullptr;
	auto* texture = painter_.texture(surface->w, surface->h);
	if (!texture) return nullptr;
	painter_.upload(texture, {0, 0, surface->w, surface->h}, static_cast<const Uint8*>(surface->pixels));
	imageTextures_.emplace(path, texture);
	return texture;
}

bool Ui::loadFont(std::string_view family, const char* path)
{
	return font_.load(family, path);
}

std::shared_ptr<Node> Ui::create(Kind kind, std::string_view tag)
{
	auto node = std::make_shared<Node>(kind, nextId_++, font_, styles_, tag);
	styles_.restyle(*node, false);
	return node;
}

bool Ui::setStyleSheet(std::string_view source, std::string& error)
{
	if (!styles_.replace(source, error)) return false;
	styles_.restyle(*root, true);
	return true;
}

std::vector<int> Ui::query(std::string_view selector, bool all, std::string& error) const
{
	return styles_.query(*root, selector, all, error);
}

int Ui::elementId(std::string_view id) const
{
	const auto* node = findElement(id);
	return node ? node->id : 0;
}

const Node* Ui::findElement(std::string_view id) const
{
	if (id.empty()) return nullptr;
	const auto findId = [&](const auto& self, const Node& node) -> const Node* {
		if (node.styleId == id) return &node;
		for (const auto& child : node.children)
			if (const auto* found = self(self, *child)) return found;
		return nullptr;
	};
	return findId(findId, *root);
}

bool Ui::init(SDL_GPUTextureFormat format, SDL_GPUShader* vertex, SDL_GPUShader* mesh, SDL_GPUShader* fragment)
{
	return painter_.init(format, vertex, mesh, fragment);
}

void Ui::layout(float displayScale)
{
	int width, height, windowWidth, windowHeight;
	if (!SDL_GetWindowSizeInPixels(window_, &width, &height) || width <= 0 || height <= 0 ||
	    !SDL_GetWindowSize(window_, &windowWidth, &windowHeight) || windowWidth <= 0 || windowHeight <= 0)
		return;
	if (displayScale <= 0.f) displayScale = SDL_GetWindowDisplayScale(window_);
	displayScale_ = std::isfinite(displayScale) && displayScale > 0.f ? displayScale : 1.f;
	font_.setPixelScale(displayScale_);
	const float logicalWidth = width / displayScale_, logicalHeight = height / displayScale_;
	const bool resized = logicalWidth_ != logicalWidth || logicalHeight_ != logicalHeight;
	logicalWidth_ = logicalWidth;
	logicalHeight_ = logicalHeight;
	unitsX_ = windowWidth / logicalWidth_;
	unitsY_ = windowHeight / logicalHeight_;
	YGNodeStyleSetWidth(root->layout, logicalWidth_);
	YGNodeStyleSetHeight(root->layout, logicalHeight_);
	updateGeometry();
	if (resized)
	{
		emit(root, "resize");
		updateGeometry();
	}
}

void Ui::updateGeometry()
{
	if (!logicalWidth_ || !logicalHeight_) { layout(); return; }
	if (pointerCapture_ && !attached(pointerCapture_)) releasePointerCapture(pointerCapture_);
	const bool layoutDirty = YGNodeIsDirty(root->layout);
	if (!layoutDirty && !root->scrollLayoutDirty) return;
	if (layoutDirty) YGNodeCalculateLayout(root->layout, logicalWidth_, logicalHeight_, YGDirectionLTR);
	root->scrollLayoutDirty = false;
	measureScroll(*root);
}

SDL_FPoint Ui::measureScroll(Node& node)
{
	auto& box = node.scroll;
	const float width = YGNodeLayoutGetWidth(node.layout), height = YGNodeLayoutGetHeight(node.layout);
	const float left = border(node, YGEdgeLeft), top = border(node, YGEdgeTop);
	box.clientWidth = std::max(0.f, width - left - border(node, YGEdgeRight));
	box.clientHeight = std::max(0.f, height - top - border(node, YGEdgeBottom));
	box.width = box.clientWidth;
	box.height = box.clientHeight;
	const auto layout = node.layout;
	const float paddingRight = YGNodeLayoutGetPadding(layout, YGEdgeRight);
	const float paddingBottom = YGNodeLayoutGetPadding(layout, YGEdgeBottom);
	for (const auto& child : node.children)
	{
		if (YGNodeStyleGetDisplay(child->layout) == YGDisplayNone) continue;
		const auto extent = measureScroll(*child);
		box.width = std::max(box.width, YGNodeLayoutGetLeft(child->layout) + extent.x + paddingRight +
			YGNodeLayoutGetMargin(child->layout, YGEdgeRight) - left);
		box.height = std::max(box.height, YGNodeLayoutGetTop(child->layout) + extent.y + paddingBottom +
			YGNodeLayoutGetMargin(child->layout, YGEdgeBottom) - top);
	}
	scrollTo(node, box.left, box.top);
	return {box.clips(ScrollAxis::X) ? width : std::max(width, left + box.width),
		box.clips(ScrollAxis::Y) ? height : std::max(height, top + box.height)};
}

void Ui::scrollTo(Node& node, float left, float top)
{
	if (node.scroll.move(std::isfinite(left) ? left : 0.f, std::isfinite(top) ? top : 0.f))
	{
		pendingScroll_.insert(node.id);
		if (node.draw) node.draw->barsDirty = true;
	}
}

bool Ui::hasLayout(const Node& node) const
{
	for (auto* current = &node; current; current = current->parent)
	{
		if (YGNodeStyleGetDisplay(current->layout) == YGDisplayNone) return false;
		if (current == root.get()) return true;
	}
	return false;
}

void Ui::attachViewport(const std::shared_ptr<Node>& node, Viewport* viewport)
{
	if (viewport) viewports_.insert_or_assign(node->id, ViewportAttachment{node, SharedPtr<Viewport>(viewport)});
	else viewports_.erase(node->id);
}

const Ui::ViewportAttachment* Ui::owningViewport(const std::shared_ptr<Node>& node) const
{
	for (auto* current = node.get(); current; current = current->parent)
	{
		const auto it = viewports_.find(current->id);
		if (it != viewports_.end()) return &it->second;
	}
	return nullptr;
}

bool Ui::viewportFocused() const
{
	const auto node = focused_.lock();
	return attached(node) && owningViewport(node);
}

InputTarget Ui::inputTarget(Viewport* fallback)
{
	auto node = focused_.lock();
	// A viewport can replace its entire UI between events. Keep the surface as
	// the focus scope even when the focused child has already been destroyed.
	if (!attached(node))
	{
		auto surface = focusSurface_.lock();
		if (!attached(surface) || !viewports_.contains(surface->id)) surface.reset();
		focus(surface);
		node = focused_.lock();
	}
	if (attached(node))
	{
		if (node->input) return {};
		const auto* owner = owningViewport(node);
		if (!owner) return {};
		const auto surface = owner->node.lock();
		if (!surface) return {};
		const auto rect = absoluteBounds(*surface);
		const auto origin = toWindow(rect.x, rect.y);
		const auto size = toWindow(rect.w, rect.h);
		return {owner->viewport->getInput(), surface->id, {origin.x, origin.y, size.x, size.y}};
	}
	if (!fallback) return {};
	const auto size = toWindow(logicalWidth_, logicalHeight_);
	return {fallback->getInput(), 0, {0, 0, size.x, size.y}};
}

void Ui::setViewportTexture(int element, const Viewport& viewport, SDL_GPUTexture* texture)
{
	const auto attachment = viewports_.find(element);
	if (attachment != viewports_.end() && attachment->second.viewport.get() == &viewport)
		attachment->second.texture = texture;
}

std::vector<Ui::ViewportSurface> Ui::visibleViewports()
{
	std::vector<ViewportSurface> visible;
	const SDL_FRect window{0, 0, logicalWidth_, logicalHeight_};
	for (auto it = viewports_.begin(); it != viewports_.end();)
	{
		const auto node = it->second.node.lock();
		if (!node)
		{
			it = viewports_.erase(it);
			continue;
		}
		auto& attachment = it->second;
		++it;
		attachment.texture = nullptr;
		if (!hasLayout(*node)) continue;
		const auto rect = absoluteBounds(*node);
		SDL_FRect region;
		if (!SDL_GetRectIntersectionFloat(&window, &rect, &region)) continue;
		for (auto* parent = node->parent; parent; parent = parent->parent)
		{
			if (!parent->scroll.clips(ScrollAxis::X) && !parent->scroll.clips(ScrollAxis::Y)) continue;
			SDL_FRect intersection;
			if (!clipChildren(*parent, scrollViewport(*parent, absoluteBounds(*parent)), region, intersection))
			{
				region = {};
				break;
			}
			region = intersection;
		}
		if (region.w > 0 && region.h > 0)
			visible.push_back({node->id, {rect.w, rect.h}, attachment.viewport});
	}
	return visible;
}

void Ui::dispatchScrollEvents()
{
	std::set<int> events;
	events.swap(pendingScroll_);
	if (dispatch)
		for (const int id : events) dispatch(id, "scroll", "");
}

bool Ui::render(SDL_GPUCommandBuffer* command, SDL_GPUTexture* target, Uint32 width, Uint32 height, bool clear)
{
	painter_.begin(width, height, displayScale_);
	drawNode(*root, 0, 0, {0, 0, logicalWidth_, logicalHeight_});
	return painter_.submit(command, target, clear);
}

SDL_FPoint Ui::fromWindow(float x, float y) const { return {x / unitsX_, y / unitsY_}; }
SDL_FPoint Ui::toWindow(float x, float y) const { return {x * unitsX_, y * unitsY_}; }

bool Ui::pointerOver(float windowX, float windowY)
{
	const auto point = fromWindow(windowX, windowY);
	return bool(hit(root, point.x, point.y));
}

bool Ui::windowDragContains(std::string_view elementId, float windowX, float windowY) const
{
	const auto* node = findElement(elementId);
	const auto point = fromWindow(windowX, windowY);
	return node && hasLayout(*node) && contains(absoluteBounds(*node), point.x, point.y);
}

int Ui::elementFromPoint(float x, float y)
{
	updateGeometry();
	const auto node = hit(root, x, y);
	return node ? node->id : -1;
}

bool Ui::pointerCaptured() const
{
	return pointerCapture_ || !pressed_.expired() || scrollDragAxis_ != ScrollAxis::None;
}

void Ui::setPointerCapture(const std::shared_ptr<Node>& node)
{
	if (pointerDownButton_ < 0 || !attached(node) || scrollDragAxis_ != ScrollAxis::None) return;
	pointerCapture_ = node;
	SDL_CaptureMouse(true);
}

void Ui::releasePointerCapture(const std::shared_ptr<Node>& node)
{
	if (!node || pointerCapture_ != node) return;
	pointerCapture_.reset();
	SDL_CaptureMouse(false);
}

SDL_FRect Ui::boundingRect(const Node& node)
{
	if (!hasLayout(node)) return {};
	updateGeometry();
	return absoluteBounds(node);
}

bool Ui::textFocused() const
{
	const auto node = focused_.lock();
	return node && node->kind == Kind::Input && attached(node);
}

void Ui::focusNode(const std::shared_ptr<Node>& node)
{
	focus(node);
}

void Ui::emitRects(const std::vector<PaintRect>& rects, float x, float y)
{
	for (const auto& item : rects)
		painter_.draw(item.texture, item.uv, {x + item.rect.x, y + item.rect.y, item.rect.w, item.rect.h}, item.color);
}

void Ui::rebuildShape(Node& node)
{
	auto& cache = *node.draw;
	cache.shape = false;
	cache.background.clear();
	cache.gpuVerts = 0;
	const float w = cache.w, h = cache.h;
	auto release = [&] {
		if (!cache.gpu) return;
		font_.painter().releaseMesh(cache.gpu);
		cache.gpu = nullptr;
		cache.gpuCapacity = 0;
	};
	if (w <= 0.f || h <= 0.f)
	{
		release();
		return;
	}
	const float radius = std::min(node.radius, std::min(w, h) * 0.5f);
	const bool shadow = hasShadow(node);
	if (radius <= 0.f && !shadow && node.gradient.size() < 2 && node.graph.size() < 2)
	{
		release();
		const float edge = std::min({node.borderWidth, w * 0.5f, h * 0.5f});
		auto add = [&](SDL_FRect r, SDL_Color color) {
			if (r.w <= 0.f || r.h <= 0.f || !color.a) return;
			cache.background.push_back({painter_.white(), r, {0.f, 0.f, 1.f, 1.f}, color});
		};
		add({0, 0, w, h}, node.background);
		add({0, 0, w, edge}, node.border);
		add({0, h - edge, w, edge}, node.border);
		add({0, edge, edge, h - 2.f * edge}, node.border);
		add({w - edge, edge, edge, h - 2.f * edge}, node.border);
		return;
	}
	std::vector<PaintVertex> verts;
	const int detail = cornerDetail(radius, cache.scale);
	if (shadow)
	{
		const float blur = node.shadowSize;
		const int shadowDetail = cornerDetail(radius + blur, cache.scale);
		fillRounded(verts, node.shadowX, node.shadowY, w, h, radius, node.shadow, shadowDetail);
		if (blur > 0.f)
		{
			const float middle = blur * 0.5f;
			SDL_Color fade = node.shadow, soft = node.shadow;
			fade.a = 0;
			soft.a /= 4;
			addRing(verts, node.shadowX - blur, node.shadowY - blur,
				w + 2.f * blur, h + 2.f * blur, radius + blur,
				node.shadowX - middle, node.shadowY - middle, w + blur, h + blur,
				radius + middle, fade, soft, shadowDetail);
			addRing(verts, node.shadowX - middle, node.shadowY - middle, w + blur, h + blur, radius + middle,
				node.shadowX, node.shadowY, w, h, radius, soft, node.shadow, shadowDetail);
		}
	}
	const float edge = std::min({node.borderWidth, w * 0.5f, h * 0.5f});
	const float fringe = edgeFeather(node, cache.scale);
	if (fringe > 0.f)
	{
		const SDL_Color edgeColor = edge > 0.f && node.border.a ? node.border : node.background;
		SDL_Color clear = edgeColor;
		clear.a = 0;
		addRing(verts, -fringe, -fringe, w + 2.f * fringe, h + 2.f * fringe,
			radius + fringe, 0, 0, w, h, radius, clear, edgeColor, detail);
	}
	fillRounded(verts, 0, 0, w, h, radius, node.background, detail);
	if (radius <= 0.f && node.gradient.size() >= 2)
	{
		const float length = node.verticalGradient ? h : w;
		float start = 0.f;
		for (size_t i = 1; i < node.gradient.size(); ++i)
		{
			const float end = length * float(i) / float(node.gradient.size() - 1);
			const auto a = node.gradient[i - 1], b = node.gradient[i];
			if (node.verticalGradient)
				addBand(verts, 0, start, w, start, w, end, 0, end, a, a, b, b);
			else
				addBand(verts, start, 0, end, 0, end, h, start, h, a, b, b, a);
			start = end;
		}
	}
	if (node.graph.size() >= 2) addGraph(verts, node, w, h, cache.scale);
	if (edge > 0.f && node.border.a)
	{
		if (w - 2.f * edge <= 0.f || h - 2.f * edge <= 0.f)
			fillRounded(verts, 0, 0, w, h, radius, node.border, detail);
		else
			addRing(verts, 0, 0, w, h, radius, edge, edge, w - 2.f * edge, h - 2.f * edge,
				std::max(0.f, radius - edge), node.border, node.border, detail);
	}
	cache.gpuVerts = Uint32(verts.size());
	if (verts.empty())
	{
		release();
		return;
	}
	if (painter_.hasDevice() &&
		!painter_.updateMesh(cache.gpu, cache.gpuCapacity, verts.data(), Uint32(verts.size() * sizeof(PaintVertex))))
	{
		cache.gpuVerts = 0;
		cache.shape = true;
	}
}

void Ui::rebuildText(Node& node)
{
	auto& cache = *node.draw;
	cache.text = false;
	cache.content.clear();
	const bool focused = node.input && !node.disabled && focused_.lock().get() == &node;
	cache.focused = focused;
	cache.composition = focused ? composition_ : std::string{};
	if (node.input)
	{
		cache.cursor = node.input->cursor();
		cache.sel0 = node.input->selectionStart();
		cache.sel1 = node.input->selectionEnd();
	}
	if (cache.w <= 0.f || cache.h <= 0.f) return;
	const float inset = YGNodeLayoutGetPadding(node.layout, YGEdgeLeft) + YGNodeLayoutGetBorder(node.layout, YGEdgeLeft);
	const float y = std::max(0.f, (cache.h - node.fontSize * 1.25f) / 2.f);
	auto addText = [&](std::string_view text, float x, SDL_Color color) {
		font_.draw(text, node.fontSize, x, y, color, node.fontFamily, cache.content);
	};
	auto addRect = [&](float x, float top, float w, float h, SDL_Color color) {
		if (w <= 0.f || h <= 0.f || !color.a) return;
		cache.content.push_back({painter_.white(), {x, top, w, h}, {0.f, 0.f, 1.f, 1.f}, color});
	};
	if (!node.input)
	{
		if (node.whiteSpace == WhiteSpace::Legacy && !cache.ellipsis) addText(node.text, inset, node.color);
		else
		{
			const auto layout = layoutNodeText(node, cache.w - 2 * inset, cache.ellipsis);
			const float lineHeight = node.fontSize * 1.25f;
			float top = std::max(0.f, (cache.h - lineHeight * float(layout.lines.size())) / 2.f);
			for (const auto& line : layout.lines)
			{
				const auto content = std::string_view(layout.text).substr(line.start, line.length);
				font_.draw(content, node.fontSize, inset, top, node.color, node.fontFamily, cache.content);
				if (line.ellipsis)
				{
					const auto marker = font_.width(U'…', node.fontSize, node.fontFamily) > 0.f ? "…" : "...";
					const float mark = font_.width(marker, node.fontSize, node.fontFamily);
					font_.draw(marker, node.fontSize, inset + line.width - mark,
						top, node.color, node.fontFamily, cache.content);
				}
				top += lineHeight;
			}
		}
		cache.caretLocal = inset;
		return;
	}
	auto& field = *node.input;
	const auto width = [&](std::string_view text) { return font_.width(text, node.fontSize, node.fontFamily); };
	if (!focused)
	{
		if (field.value().empty()) addText(node.placeholder, inset, placeholderColor);
		else addText(field.value(), inset, node.color);
		cache.caretLocal = inset;
		return;
	}
	const std::string_view composition = cache.composition;
	const int first = field.selectionStart(), last = field.selectionEnd();
	const bool selected = first != last;
	const bool composing = !composition.empty();
	const int compositionStart = selected ? first : field.cursor();
	const int compositionEnd = selected ? last : field.cursor();
	const float compositionX = composing ? width(field.slice(0, compositionStart)) : 0.f;
	const float compositionWidth = composing ? width(composition) : 0.f;
	const float caret = composing ? compositionX + compositionWidth : width(field.slice(0, field.cursor()));
	const float viewport = std::max(0.f, cache.w - 2.f * inset - 2.f);
	const float contentWidth = composing
		? compositionX + compositionWidth + width(field.slice(compositionEnd, field.length()))
		: width(field.value());
	node.inputScroll = std::clamp(node.inputScroll, std::max(0.f, caret - viewport),
		std::max(0.f, std::min(caret, contentWidth - viewport)));
	const float x = inset - node.inputScroll;
	if (composing)
	{
		addText(field.slice(0, compositionStart), x, node.color);
		addText(composition, x + compositionX, node.color);
		addText(field.slice(compositionEnd, field.length()), x + compositionX + compositionWidth, node.color);
		addRect(x + compositionX, y + node.fontSize + 2.f, compositionWidth, 1.f, node.color);
	}
	else if (field.value().empty())
		addText(node.placeholder, x, placeholderColor);
	else
	{
		if (selected)
			addRect(x + width(field.slice(0, first)), y, width(field.slice(first, last)), node.fontSize * 1.25f, {33, 75, 116, 255});
		addText(field.value(), x, node.color);
	}
	addRect(x + caret, y + 2.f, 1.f, float(node.fontSize), node.color);
	cache.caretLocal = x + caret;
}

void Ui::rebuildBars(Node& node)
{
	auto& cache = *node.draw;
	cache.barsDirty = false;
	cache.bars.clear();
	const SDL_FRect local{border(node, YGEdgeLeft), border(node, YGEdgeTop), node.scroll.clientWidth, node.scroll.clientHeight};
	auto add = [&](const SDL_FRect& rect, SDL_Color color) {
		if (rect.w <= 0.f || rect.h <= 0.f || !color.a) return;
		cache.bars.push_back({painter_.white(), rect, {0.f, 0.f, 1.f, 1.f}, color});
	};
	for (const auto axis : {ScrollAxis::X, ScrollAxis::Y})
	{
		const auto bar = node.scroll.bar(axis, local);
		add(bar.track, node.scroll.trackColor);
		if (bar.thumb.w <= 0.f || bar.thumb.h <= 0.f) continue;
		auto thumb = bar.thumb;
		auto color = node.scroll.thumbColor;
		if (cache.drag == axis)
			color = {81, 153, 226, color.a};
		else if (cache.scrollHover == axis)
		{
			auto brighten = [](Uint8 channel) { return Uint8(channel + (255 - channel) / 4); };
			color = {brighten(color.r), brighten(color.g), brighten(color.b), color.a};
		}
		const bool horizontal = axis == ScrollAxis::X;
		const float inset = std::min(2.f, (horizontal ? thumb.h : thumb.w) * 0.2f);
		thumb.x += inset;
		thumb.y += inset;
		thumb.w -= 2.f * inset;
		thumb.h -= 2.f * inset;
		// Three quads soften the ends while staying in the rectangle batches.
		const float cap = std::min(1.f, std::min(thumb.w, thumb.h) * 0.25f);
		if (horizontal)
		{
			add({thumb.x + cap, thumb.y, thumb.w - 2.f * cap, thumb.h}, color);
			add({thumb.x, thumb.y + cap, cap, thumb.h - 2.f * cap}, color);
			add({thumb.x + thumb.w - cap, thumb.y + cap, cap, thumb.h - 2.f * cap}, color);
		}
		else
		{
			add({thumb.x, thumb.y + cap, thumb.w, thumb.h - 2.f * cap}, color);
			add({thumb.x + cap, thumb.y, thumb.w - 2.f * cap, cap}, color);
			add({thumb.x + cap, thumb.y + thumb.h - cap, thumb.w - 2.f * cap, cap}, color);
		}
	}
}

void Ui::syncDraw(Node& node, const SDL_FRect& rect)
{
	auto& cache = *node.draw;
	if (cache.w != rect.w || cache.h != rect.h || cache.border != node.borderWidth)
	{
		cache.shape = cache.text = cache.barsDirty = true;
		cache.w = rect.w;
		cache.h = rect.h;
		cache.border = node.borderWidth;
	}
	if (cache.scale != font_.pixelScale())
	{
		cache.text = true;
		if (node.radius > 0.f || hasShadow(node)) cache.shape = true;
		cache.scale = font_.pixelScale();
	}
	const bool ellipsis = node.kind == Kind::Text && node.parent && node.parent->textEllipsis &&
		node.parent->scroll.clips(ScrollAxis::X);
	if (cache.ellipsis != ellipsis)
	{
		cache.ellipsis = ellipsis;
		cache.text = true;
	}
	if (cache.scrollW != node.scroll.width || cache.scrollH != node.scroll.height ||
		cache.clientW != node.scroll.clientWidth || cache.clientH != node.scroll.clientHeight)
	{
		cache.barsDirty = true;
		cache.scrollW = node.scroll.width;
		cache.scrollH = node.scroll.height;
		cache.clientW = node.scroll.clientWidth;
		cache.clientH = node.scroll.clientHeight;
	}
	if (node.input)
	{
		const bool focused = !node.disabled && focused_.lock().get() == &node;
		const std::string composition = focused ? composition_ : std::string{};
		if (cache.focused != focused || cache.cursor != node.input->cursor() ||
			cache.sel0 != node.input->selectionStart() || cache.sel1 != node.input->selectionEnd() ||
			cache.composition != composition)
			cache.text = true;
	}
	const ScrollAxis drag = scrollDrag_.lock().get() == &node ? scrollDragAxis_ : ScrollAxis::None;
	const ScrollAxis scrollHover = hovered_.lock().get() == &node ? scrollHoverAxis_ : ScrollAxis::None;
	if (cache.drag != drag || cache.scrollHover != scrollHover)
	{
		cache.barsDirty = true;
		cache.drag = drag;
		cache.scrollHover = scrollHover;
	}
	if (cache.shape) rebuildShape(node);
	if (isLeaf(node.kind))
	{
		if (cache.text) rebuildText(node);
	}
	else
		cache.text = false;
	if (isLeaf(node.kind)) cache.barsDirty = false;
	else if (cache.barsDirty) rebuildBars(node);
}

void Ui::drawNode(Node& node, float parentX, float parentY, const SDL_FRect& clip)
{
	if (YGNodeStyleGetDisplay(node.layout) == YGDisplayNone) return;
	const auto rect = bounds(node, parentX, parentY);
	const auto viewport = scrollViewport(node, rect);
	const auto painted = paintBounds(node, rect, displayScale_);
	const bool visible = SDL_HasRectIntersectionFloat(&clip, &painted);
	if (!visible && !node.subtreeHasShadow)
	{
		auto extent = rect;
		if (!node.scroll.clips(ScrollAxis::X)) extent.w = std::max(extent.w, node.scroll.width + border(node, YGEdgeLeft));
		if (!node.scroll.clips(ScrollAxis::Y)) extent.h = std::max(extent.h, node.scroll.height + border(node, YGEdgeTop));
		if (!SDL_HasRectIntersectionFloat(&clip, &extent)) return;
	}
	const auto canvas = painter_.canvasScope(node.tag == "ui-canvas");
	if (visible)
	{
		syncDraw(node, rect);
		const auto& cache = *node.draw;
		if (cache.gpuVerts && cache.gpu)
			painter_.drawMesh(cache.gpu, cache.gpuVerts, rect.x, rect.y, painted, clip);
		else
		{
			painter_.clip(&clip);
			emitRects(cache.background, rect.x, rect.y);
		}
		if (const auto viewport = viewports_.find(node.id); viewport != viewports_.end() && viewport->second.texture)
		{
			painter_.clip(&clip);
			painter_.draw(viewport->second.texture, {0, 0, 1, 1}, rect, {255, 255, 255, 255});
		}
		if (node.tag == "img" && painter_.hasDevice())
		{
			const auto* src = node.attribute("src");
			if (src && !src->empty())
				if (auto* texture = imageTexture(*src, node.attribute("data-base-level") != nullptr))
				{
					painter_.clip(&clip);
					painter_.draw(texture, {0, 0, 1, 1}, rect, {255, 255, 255, 255});
				}
		}
	}
	if (isLeaf(node.kind))
	{
		if (!visible || rect.w <= 0 || rect.h <= 0) return;
		const auto& cache = *node.draw;
		const auto textArea = textClip(node, rect);
		SDL_FRect textScissor;
		if (!SDL_GetRectIntersectionFloat(&clip, &textArea, &textScissor)) return;
		painter_.clip(&textScissor);
		emitRects(cache.content, rect.x, rect.y);
		if (node.input && !node.disabled && focused_.lock().get() == &node)
			positionInputMethod(textArea, rect.x + cache.caretLocal);
		return;
	}
	SDL_FRect childClip;
	if (clipChildren(node, viewport, clip, childClip))
		for (const auto& child : node.children) drawNode(*child, rect.x - node.scroll.left, rect.y - node.scroll.top, childClip);
	if (visible && !node.draw->bars.empty())
	{
		painter_.clip(&clip);
		emitRects(node.draw->bars, rect.x, rect.y);
	}
}

void Ui::positionInputMethod(const SDL_FRect& clip, float caret)
{
	const auto start = toWindow(clip.x, clip.y);
	const auto end = toWindow(clip.x + clip.w, clip.y + clip.h);
	const int x = int(std::floor(start.x)), y = int(std::floor(start.y));
	const SDL_Rect area{x, y, int(std::ceil(end.x)) - x, int(std::ceil(end.y)) - y};
	SDL_SetTextInputArea(window_, &area, std::clamp(int(std::round(toWindow(caret, 0).x)) - x, 0, area.w));
}

std::shared_ptr<Node> Ui::hit(const std::shared_ptr<Node>& node, float x, float y,
	float parentX, float parentY, ScrollAxis* scrollbar)
{
	if (node->disabled || YGNodeStyleGetDisplay(node->layout) == YGDisplayNone) return {};
	const auto rect = bounds(*node, parentX, parentY);
	const auto& box = node->scroll;
	const auto viewport = scrollViewport(*node, rect);
	for (const auto axis : {ScrollAxis::X, ScrollAxis::Y})
		if (contains(box.bar(axis, viewport).track, x, y))
		{
			if (scrollbar) *scrollbar = axis;
			return node;
		}
	if ((!box.clips(ScrollAxis::X) || (x >= viewport.x && x < viewport.x + viewport.w)) &&
	    (!box.clips(ScrollAxis::Y) || (y >= viewport.y && y < viewport.y + viewport.h)))
		for (auto child = node->children.rbegin(); child != node->children.rend(); ++child)
			if (auto result = hit(*child, x, y, rect.x - box.left, rect.y - box.top, scrollbar)) return result;
	if ((node->kind == Kind::Button || node->kind == Kind::Input || node->pointerSurface ||
	     box.allowsInput(ScrollAxis::X) || box.allowsInput(ScrollAxis::Y)) && contains(rect, x, y))
		return node;
	return {};
}

bool Ui::wheel(const SDL_MouseWheelEvent& event, bool viewportCapture)
{
	const auto point = fromWindow(event.mouse_x, event.mouse_y);
	auto node = hit(root, point.x, point.y);
	if (!node) return viewportFocused();
	// Wheel handlers follow the pointer. Raw input stays with the focused surface.
	const bool outside = owningViewport(node) != owningViewport(focused_.lock());
	if (outside && (viewportCapture || pointerCapture_)) return true;
	constexpr float pixelsPerTick = 40.f;
	const float direction = event.direction == SDL_MOUSEWHEEL_FLIPPED ? -1.f : 1.f;
	float dx = direction * event.x * pixelsPerTick, dy = -direction * event.y * pixelsPerTick;
	if ((SDL_GetModState() & SDL_KMOD_SHIFT) && !dx) { dx = dy; dy = 0; }
	if (dispatch && dispatch(node->id, "wheel", std::to_string(dx) + " " + std::to_string(dy))) return true;
	bool scrolled = false;
	updateGeometry();
	if (!attached(node)) return true;
	for (auto* scroll = node.get(); scroll && (dx || dy); scroll = scroll->parent)
	{
		const auto& box = scroll->scroll;
		const float left = box.left, top = box.top;
		scrollTo(*scroll, left + (box.allowsInput(ScrollAxis::X) ? dx : 0.f),
			top + (box.allowsInput(ScrollAxis::Y) ? dy : 0.f));
		scrolled |= left != box.left || top != box.top;
		dx -= box.left - left;
		dy -= box.top - top;
	}
	return outside || scrolled;
}

void Ui::startScrollDrag(const std::shared_ptr<Node>& node, ScrollAxis axis, float x, float y)
{
	const auto bar = node->scroll.bar(axis, scrollViewport(*node, absoluteBounds(*node)));
	const bool horizontal = axis == ScrollAxis::X;
	const float position = horizontal ? x : y;
	const float start = horizontal ? bar.thumb.x : bar.thumb.y;
	if (contains(bar.thumb, x, y))
	{
		scrollDrag_ = node;
		scrollDragAxis_ = axis;
		scrollDragOffset_ = position - start;
		SDL_CaptureMouse(true);
	}
	else
	{
		const auto& box = node->scroll;
		const float direction = position < start ? -1.f : 1.f;
		scrollTo(*node, box.left + (horizontal ? box.clientWidth * direction : 0.f),
			box.top + (horizontal ? 0.f : box.clientHeight * direction));
	}
}

void Ui::dragScroll(float x, float y)
{
	auto node = scrollDrag_.lock();
	if (!attached(node)) return;
	const auto axis = scrollDragAxis_;
	const auto& box = node->scroll;
	const auto bar = box.bar(axis, scrollViewport(*node, absoluteBounds(*node)));
	const bool horizontal = axis == ScrollAxis::X;
	const float travel = horizontal ? bar.track.w - bar.thumb.w : bar.track.h - bar.thumb.h;
	if (travel <= 0.f) return;
	const float position = horizontal ? x - bar.track.x : y - bar.track.y;
	const float offset = (position - scrollDragOffset_) * box.range(axis) / travel;
	scrollTo(*node, horizontal ? offset : box.left, horizontal ? box.top : offset);
}

void Ui::reveal(Node& node)
{
	for (auto* ancestor = node.parent; ancestor; ancestor = ancestor->parent)
	{
		const auto& box = ancestor->scroll;
		if (box.range(ScrollAxis::X) <= 0.f && box.range(ScrollAxis::Y) <= 0.f) continue;
		const auto viewport = scrollViewport(*ancestor, absoluteBounds(*ancestor));
		const auto rect = absoluteBounds(node);
		const auto delta = [](float start, float size, float edge, float length) {
			if (start < edge || size > length) return start - edge;
			return std::max(0.f, start + size - edge - length);
		};
		scrollTo(*ancestor, box.left + delta(rect.x, rect.w, viewport.x, viewport.w),
			box.top + delta(rect.y, rect.h, viewport.y, viewport.h));
	}
}

bool Ui::attached(const std::shared_ptr<Node>& node) const
{
	if (!node || node->disabled) return false;
	for (auto* current = node.get(); current; current = current->parent)
	{
		if (YGNodeStyleGetDisplay(current->layout) == YGDisplayNone || current->disabled) return false;
		if (current == root.get()) return true;
	}
	return false;
}

void Ui::emit(const std::shared_ptr<Node>& node, const char* type)
{
	if (node && dispatch)
		dispatch(node->id, type, node->input ? node->input->value() : std::string{});
}

void Ui::focus(const std::shared_ptr<Node>& node)
{
	auto previous = focused_.lock();
	const auto* owner = owningViewport(node);
	focusSurface_ = owner ? owner->node : std::weak_ptr<Node>{};
	if (node == previous) return;
	if (previous && previous->input) previous->inputScroll = 0;
	focused_ = node;
	composition_.clear();
	if (previous) previous->setStyleState(StyleState::Focus, false);
	if (node) node->setStyleState(StyleState::Focus, true);
	if (node && node->kind == Kind::Input) SDL_StartTextInput(window_);
	else SDL_StopTextInput(window_);
	emit(previous, "blur");
	if (attached(node)) emit(node, "focus");
}

void Ui::hover(const std::shared_ptr<Node>& node, ScrollAxis scrollbar)
{
	scrollHoverAxis_ = scrollbar;
	auto previous = hovered_.lock();
	if (previous == node) return;
	hovered_ = node;
	if (previous) previous->setStyleState(StyleState::Hover, false);
	if (node) node->setStyleState(StyleState::Hover, true);
	emit(previous, "mouseleave");
	if (attached(node)) emit(node, "mouseenter");
}

void Ui::tab(bool backwards)
{
	std::vector<std::shared_ptr<Node>> order;
	const auto visit = [&](const auto& self, const std::shared_ptr<Node>& node) -> void {
		if (node->disabled || YGNodeStyleGetDisplay(node->layout) == YGDisplayNone) return;
		if (node->kind == Kind::Button || node->kind == Kind::Input) order.push_back(node);
		for (const auto& child : node->children) self(self, child);
	};
	visit(visit, root);
	if (order.empty()) { focus({}); return; }
	const auto found = std::find(order.begin(), order.end(), focused_.lock());
	std::shared_ptr<Node> next;
	if (found == order.end()) next = backwards ? order.back() : order.front();
	else
	{
		const size_t index = size_t(found - order.begin());
		next = order[(index + (backwards ? order.size() - 1 : 1)) % order.size()];
	}
	focus(next);
	if (attached(next)) { updateGeometry(); reveal(*next); }
}

void Ui::inputChanged(const std::shared_ptr<Node>& node)
{
	YGNodeMarkDirty(node->layout);
	if (node->draw) node->draw->text = true;
	emit(node, "input");
}

bool Ui::emitPointer(const std::shared_ptr<Node>& node, const char* type, float x, float y, int button)
{
	if (!node || !dispatch) return false;
	return dispatch(node->id, type, std::to_string(x) + " " + std::to_string(y) + " " + std::to_string(button) +
		" " + ((SDL_GetModState() & SDL_KMOD_CTRL) ? "1" : "0") +
		" " + ((SDL_GetModState() & SDL_KMOD_SHIFT) ? "1" : "0") +
		" " + ((SDL_GetModState() & SDL_KMOD_ALT) ? "1" : "0") +
		" " + ((SDL_GetModState() & SDL_KMOD_GUI) ? "1" : "0"));
}

void Ui::cancelInput()
{
	if (scrollDragAxis_ != ScrollAxis::None) SDL_CaptureMouse(false);
	scrollDragAxis_ = ScrollAxis::None;
	scrollDrag_.reset();
	pointerDownButton_ = -1;
	const auto target = pointerCapture_ ? pointerCapture_ : pressed_.lock();
	emitPointer(target, "pointercancel", 0, 0, -1);
	releasePointerCapture(pointerCapture_);
	pressed_.reset();
	lastClicked_.reset();
	hover({});
	if (!composition_.empty())
	{
		SDL_ClearComposition(window_);
		composition_.clear();
	}
}

bool Ui::handle(const SDL_Event& windowEvent, bool viewportCapture)
{
	updateGeometry();
	SDL_Event event = windowEvent;
	if (event.type == SDL_EVENT_MOUSE_MOTION)
	{
		const auto point = fromWindow(event.motion.x, event.motion.y);
		event.motion.x = point.x;
		event.motion.y = point.y;
	}
	if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN || event.type == SDL_EVENT_MOUSE_BUTTON_UP)
	{
		const auto point = fromWindow(event.button.x, event.button.y);
		event.button.x = point.x;
		event.button.y = point.y;
	}
	if (event.type == SDL_EVENT_MOUSE_WHEEL) return wheel(event.wheel, viewportCapture);
	auto current = focused_.lock();
	if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST)
	{
		if (viewportFocused()) restoreFocus_ = current;
		cancelInput();
		focus({});
		emit(root, "windowblur");
	}
	else if (event.type == SDL_EVENT_WINDOW_FOCUS_GAINED)
	{
		const auto previous = restoreFocus_.lock();
		restoreFocus_.reset();
		if (!current && attached(previous) && owningViewport(previous)) focus(previous);
		emit(root, "windowfocus");
	}
	else if (event.type == SDL_EVENT_WINDOW_MAXIMIZED || event.type == SDL_EVENT_WINDOW_RESTORED)
		emit(root, "windowstatechange");
	if (event.type == SDL_EVENT_WINDOW_MOUSE_LEAVE) hover({});
	if (event.type == SDL_EVENT_MOUSE_MOTION)
	{
		if (scrollDragAxis_ != ScrollAxis::None)
		{
			dragScroll(event.motion.x, event.motion.y);
			return true;
		}
		auto pressed = pressed_.lock();
		if (pressed && pressed == current && pressed->input && (event.motion.state & SDL_BUTTON_LMASK))
			pointInput(*pressed, event.motion.x, true);
		ScrollAxis scrollbar = ScrollAxis::None;
		auto target = pointerCapture_ ? pointerCapture_ : hit(root, event.motion.x, event.motion.y, 0, 0, &scrollbar);
		if (viewportCapture && !pointerCapture_ && owningViewport(target) != owningViewport(current))
			target = current;
		if (!pointerCapture_) hover(target, scrollbar);
		const auto* viewport = owningViewport(target);
		const auto* focused = owningViewport(current);
		if (viewport && viewport != focused) return true;
		const bool outside = viewport != focused;
		return emitPointer(target, "pointermove", event.motion.x, event.motion.y, -1) || outside;
	}
	if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN || event.type == SDL_EVENT_MOUSE_BUTTON_UP)
	{
		const auto& mouse = event.button;
		const bool down = event.type == SDL_EVENT_MOUSE_BUTTON_DOWN;
		const bool primary = mouse.button == SDL_BUTTON_LEFT;
		const int button = mouse.button >= SDL_BUTTON_X1 ? mouse.button - 1
			: mouse.button == SDL_BUTTON_RIGHT ? 2 : mouse.button == SDL_BUTTON_MIDDLE ? 1 : 0;
		if (down && !pointerCapture_) pointerDownButton_ = button;
		const bool released = !down && pointerDownButton_ == button;
		if (released) pointerDownButton_ = -1;
		if (!down && primary && scrollDragAxis_ != ScrollAxis::None)
		{
			dragScroll(mouse.x, mouse.y);
			scrollDragAxis_ = ScrollAxis::None;
			scrollDrag_.reset();
			SDL_CaptureMouse(false);
			ScrollAxis scrollbar = ScrollAxis::None;
			auto target = hit(root, mouse.x, mouse.y, 0, 0, &scrollbar);
			hover(target, scrollbar);
			return true;
		}
		ScrollAxis scrollbar = ScrollAxis::None;
		auto node = hit(root, mouse.x, mouse.y, 0, 0, &scrollbar);
		const auto captured = pointerCapture_ ? pointerCapture_ :
			(viewportCapture && !down && owningViewport(node) != owningViewport(current) ? current : nullptr);
		const auto* owner = owningViewport(node);
		const auto surface = owner ? owner->node.lock() : nullptr;
		const bool control = node && (node->input || node->kind == Kind::Button);
		if (down && !captured)
		{
			if (surface && !control) focus(surface);
			else if (owningViewport(current)) focus({});
		}
		const bool canceled = emitPointer(captured ? captured : node,
			down ? "pointerdown" : "pointerup", mouse.x, mouse.y, button);
		if (released) releasePointerCapture(pointerCapture_);
		if (primary && down)
		{
			pressed_.reset();
			if (canceled) return true;
			if (!pointerCapture_ && scrollbar != ScrollAxis::None)
			{
				// Pointer handlers can raise a window, invalidating its Yoga layout before the default action.
				updateGeometry();
				ScrollAxis currentBar = ScrollAxis::None;
				if (hit(root, mouse.x, mouse.y, 0, 0, &currentBar) == node && currentBar == scrollbar)
					startScrollDrag(node, scrollbar, mouse.x, mouse.y);
				return true;
			}
			pressed_ = node;
			focus(control ? node : surface);
			if (attached(node) && node->input)
			{
				if (!composition_.empty())
				{
					SDL_ClearComposition(window_);
					composition_.clear();
				}
				pointInput(*node, mouse.x, (SDL_GetModState() & SDL_KMOD_SHIFT) != 0);
			}
		}
		else if (primary)
		{
			const bool clicked = node && node == pressed_.lock() && attached(node);
			pressed_.reset();
			const bool doubleClicked = mouse.clicks == 2 && node == lastClicked_.lock();
			lastClicked_ = clicked && !canceled ? node : nullptr;
			if (clicked && !canceled)
			{
				emitPointer(node, "click", mouse.x, mouse.y, button);
				if (doubleClicked && attached(node)) emit(node, "dblclick");
			}
		}
		// A control can transfer focus while handling a press. Do not forward that
		// same press to the newly focused surface.
		return canceled || control || surface != focused_.lock();
	}
	if (current && current->input)
	{
		if (event.type == SDL_EVENT_TEXT_EDITING) composition_ = event.edit.text;
		if (event.type == SDL_EVENT_TEXT_INPUT)
		{
			composition_.clear();
			if (current->input->insert(event.text.text)) inputChanged(current);
		}
	}
	if (event.type == SDL_EVENT_KEY_DOWN)
	{
		if (event.key.key == SDLK_ESCAPE && !composition_.empty())
		{
			SDL_ClearComposition(window_);
			composition_.clear();
			return true;
		}
		if (current && dispatch && dispatch(current->id, "keydown", SDL_GetKeyName(event.key.key))) return true;
		if (event.key.key == SDLK_ESCAPE) return false;
		if (event.key.key == SDLK_TAB)
		{
			if (viewportFocused()) return false;
			tab((event.key.mod & SDL_KMOD_SHIFT) != 0);
			return true;
		}
		const bool enter = event.key.key == SDLK_RETURN || event.key.key == SDLK_KP_ENTER;
		if (current && current->input && composition_.empty())
		{
			if (current->input->key(event.key.key, event.key.mod)) inputChanged(current);
			if (enter && !event.key.repeat) emit(current, "change");
		}
		if (current && current->kind == Kind::Button && !event.key.repeat &&
		    (enter || event.key.key == SDLK_SPACE))
		{
			emit(current, "click");
			return true;
		}
		return current && current->input;
	}
	return false;
}

}

void ui_init(class App&) {}
