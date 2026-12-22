#pragma once
#include "TextLayout.h"

#include "FontAtlas.h"
#include "ScrollBox.h"
#include "StyleSheet.h"
#include "Viewport.h"
#include "InputRouter.h"
#include <yoga/Yoga.h>
#include <functional>
#include <map>
#include <memory>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace NB3DUI {

class TextField;

enum class Kind { Box, Text, Button, Input };

struct DrawCache {
	bool shape{true};
	bool text{true};
	bool barsDirty{true};
	float w{-1}, h{-1}, border{-1}, scale{-1};
	float scrollW{-1}, scrollH{-1}, clientW{-1}, clientH{-1};
	int cursor{-2}, sel0{-2}, sel1{-2};
	ScrollAxis drag{ScrollAxis::None}, scrollHover{ScrollAxis::None};
	bool focused{false};
	bool ellipsis{};
	std::string composition;
	float caretLocal{};
	std::vector<PaintRect> background, content, bars;
	SDL_GPUBuffer* gpu{};
	Uint32 gpuCapacity{};
	Uint32 gpuVerts{};
};

struct Node {
	Node(Kind kind, int id, FontAtlas& font, StyleSheet& styles, std::string_view tag);
	~Node();
	void insert(const std::shared_ptr<Node>& child, const std::shared_ptr<Node>& before);
	void remove(const std::shared_ptr<Node>& child);
	void set(std::string_view name, std::string_view value);
	const std::string* attribute(std::string_view name) const;
	void setAttribute(std::string_view name, std::string_view value);
	void removeAttribute(std::string_view name);
	void setStyleProperty(std::string_view name, std::string_view value);
	void setStyleState(StyleState state, bool active);

	Kind kind;
	int id;
	YGNodeRef layout;
	FontAtlas& font;
	StyleSheet& styles;
	std::string tag, styleId;
	std::vector<std::string> styleClasses;
	unsigned styleStates{};
	std::vector<StyleDeclaration> inlineStyle, resolvedStyle;
	Node* parent{};
	std::vector<std::shared_ptr<Node>> children;
	std::string text, placeholder;
	std::unique_ptr<TextField> input;
	float inputScroll{};
	ScrollBox scroll;
	std::vector<SDL_Color> gradient;
	bool verticalGradient{};
	std::vector<SDL_FPoint> graph;
	SDL_Color graphStroke{}, graphFill{};
		SDL_Color color{235, 239, 248, 255}, background{}, border{}, shadow{};
		float borderWidth{}, radius{}, shadowX{}, shadowY{}, shadowSize{};
		std::unique_ptr<DrawCache> draw;
		int fontSize{16};
	std::string fontFamily;
	WhiteSpace whiteSpace{WhiteSpace::Legacy};
	bool breakWords{}, textEllipsis{};
	bool disabled{};
	bool pointerSurface{};
	bool scrollLayoutDirty{};
	bool subtreeHasShadow{};

private:
	void unlink(const std::shared_ptr<Node>& child);
	void applyAttribute(std::string_view name, std::string_view value);
	std::vector<std::pair<std::string, std::string>> attributes_;
};

class Ui {
public:
	Ui(SDL_Window* window, SDL_GPUDevice* device);
	~Ui();
		bool init(SDL_GPUTextureFormat format, SDL_GPUShader* vertex, SDL_GPUShader* mesh, SDL_GPUShader* fragment);
	bool loadFont(std::string_view family, const char* path);
	std::shared_ptr<Node> create(Kind kind, std::string_view tag = {});
	bool setStyleSheet(std::string_view source, std::string& error);
	std::vector<int> query(std::string_view selector, bool all, std::string& error) const;
	int elementId(std::string_view id) const;
	const Node* findElement(std::string_view id) const;
	struct ViewportSurface
	{
		int element;
		SDL_FPoint size;
		SharedPtr<Viewport> viewport;
	};
	void attachViewport(const std::shared_ptr<Node>& node, Viewport* viewport);
	InputTarget inputTarget(Viewport* fallback);
	bool viewportFocused() const;
	std::vector<ViewportSurface> visibleViewports();
	void setViewportTexture(int element, const Viewport& viewport, SDL_GPUTexture* texture);
	float displayScale() const { return displayScale_; }
	void layout(float displayScale = 0.f);
	bool render(SDL_GPUCommandBuffer* command, SDL_GPUTexture* target, Uint32 width, Uint32 height, bool clear = false);
	bool pointerOver(float windowX, float windowY);
	bool windowDragContains(std::string_view elementId, float windowX, float windowY) const;
	int elementFromPoint(float x, float y);
	bool pointerCaptured() const;
	void setPointerCapture(const std::shared_ptr<Node>& node);
	void releasePointerCapture(const std::shared_ptr<Node>& node);
	SDL_FRect boundingRect(const Node& node);
	bool textFocused() const;
	void focusNode(const std::shared_ptr<Node>& node);
	void updateGeometry();
	bool hasLayout(const Node& node) const;
	void scrollTo(Node& node, float left, float top);
	void dispatchScrollEvents();
	void cancelInput();
	SDL_FPoint toWindow(float x, float y) const;
	bool handle(const SDL_Event& event, bool viewportCapture);

	std::function<bool(int, const char*, const std::string&)> dispatch;
	std::shared_ptr<Node> root;

private:
	SDL_GPUTexture* imageTexture(const std::string& path, bool baseLevel);
		void drawNode(Node& node, float parentX, float parentY, const SDL_FRect& clip);
		void syncDraw(Node& node, const SDL_FRect& rect);
		void rebuildShape(Node& node);
		void rebuildText(Node& node);
		void rebuildBars(Node& node);
		void emitRects(const std::vector<PaintRect>& rects, float x, float y);
		SDL_FPoint measureScroll(Node& node);
		SDL_FPoint fromWindow(float x, float y) const;
		void positionInputMethod(const SDL_FRect& clip, float caret);
	std::shared_ptr<Node> hit(const std::shared_ptr<Node>& node, float x, float y,
		float parentX = 0, float parentY = 0, ScrollAxis* scrollbar = nullptr);
	bool wheel(const SDL_MouseWheelEvent& event, bool viewportCapture);
	bool emitPointer(const std::shared_ptr<Node>& node, const char* type, float x, float y, int button);
	void startScrollDrag(const std::shared_ptr<Node>& node, ScrollAxis axis, float x, float y);
	void dragScroll(float x, float y);
	void reveal(Node& node);
	void focus(const std::shared_ptr<Node>& node);
	void hover(const std::shared_ptr<Node>& node, ScrollAxis scrollbar = ScrollAxis::None);
	void tab(bool backwards);
	bool attached(const std::shared_ptr<Node>& node) const;
	void emit(const std::shared_ptr<Node>& node, const char* type);
	void inputChanged(const std::shared_ptr<Node>& node);

	SDL_Window* window_;
	GpuPainter painter_;
	float displayScale_{1.f}, unitsX_{1.f}, unitsY_{1.f};
	float logicalWidth_{}, logicalHeight_{};
	struct ViewportAttachment
	{
		std::weak_ptr<Node> node;
		SharedPtr<Viewport> viewport;
		SDL_GPUTexture* texture{};
	};
	const ViewportAttachment* owningViewport(const std::shared_ptr<Node>& node) const;
	std::map<int, ViewportAttachment> viewports_;
	std::map<std::string, SDL_GPUTexture*> imageTextures_;
	FontAtlas font_;
	StyleSheet styles_;
	int nextId_{1};
	std::weak_ptr<Node> hovered_, pressed_, focused_, lastClicked_, restoreFocus_;
	std::weak_ptr<Node> focusSurface_;
	std::weak_ptr<Node> scrollDrag_;
	std::shared_ptr<Node> pointerCapture_;
	int pointerDownButton_ = -1;
	ScrollAxis scrollDragAxis_{ScrollAxis::None}, scrollHoverAxis_{ScrollAxis::None};
	float scrollDragOffset_{};
	std::set<int> pendingScroll_;
	std::string composition_;
};

}
