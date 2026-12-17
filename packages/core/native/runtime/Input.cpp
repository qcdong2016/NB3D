#include "Input.h"

#include <SDL3/SDL.h>

namespace {
bool active{};
}

bool Input::isKeyDown(KeyCode key)
{
	if (!active) return false;
	const auto code = static_cast<SDL_Scancode>(key);
	int count = 0;
	const bool* state = SDL_GetKeyboardState(&count);
	return state && code > SDL_SCANCODE_UNKNOWN && code < count && state[code];
}

void Input::setActive(bool value)
{
	active = value;
}
