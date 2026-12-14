#pragma once

#include <functional>
#include <memory>

namespace VibeUI { class Ui; }

class WindowRuntime
{
public:
	using PrepareScene = std::function<void(unsigned width, unsigned height)>;
	using HandleEscape = std::function<bool()>;
	using CanClose = std::function<bool()>;

	WindowRuntime();
	~WindowRuntime();
	void start(const char* title, int width, int height, unsigned frameLimit, bool borderless = false);
	bool step(const PrepareScene& prepareScene, const HandleEscape& handleEscape, const CanClose& canClose,
		bool inputBlocked = false);
	VibeUI::Ui& ui();

private:
	struct State;
	std::unique_ptr<State> state_;
};
