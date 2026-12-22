#pragma once

#include "Viewport.h"
#include <functional>
#include <memory>

namespace NB3DUI { class Ui; }

class WindowRuntime
{
public:
	using PrepareScene = Viewport::PrepareScene;
	using HandleEscape = std::function<bool()>;
	using CanClose = std::function<bool()>;

	WindowRuntime();
	~WindowRuntime();
	void start(const char* title, int width, int height, unsigned frameLimit, bool borderless = false);
	bool step(const PrepareScene& prepareScene, const HandleEscape& handleEscape, const CanClose& canClose,
		bool inputBlocked = false, const std::function<void()>& update = {});
	NB3DUI::Ui& ui();

private:
	struct State;
	std::unique_ptr<State> state_;
};
