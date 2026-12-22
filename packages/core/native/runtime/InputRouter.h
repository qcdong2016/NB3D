#pragma once
#include "Input.h"
#include <SDL3/SDL.h>

// A host maps a focused surface into window coordinates. A viewport may be mirrored.
struct InputTarget
{
	InputContext* context{};
	int surface{};
	SDL_FRect bounds{};
};

// One router per native window. Hosts dispatch controls first and report consumption.
class InputRouter
{
public:
	~InputRouter();
	void beginFrame();
	void setWindowFocus(bool focused);
	bool routeTo(InputTarget target);
	void dispatch(const SDL_Event& event, bool handled);
	bool capturesPointer() const;

private:
	bool focused_{true};
	SharedPtr<InputContext> context_;
	int surface_{};
	SDL_FRect bounds_{};
};
