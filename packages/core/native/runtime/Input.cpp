#include "Input.h"

#include <SDL3/SDL.h>
#include <array>

namespace {
constexpr int keyCount = SDL_SCANCODE_COUNT;
constexpr int mouseButtonCount = 8;
bool active{};
bool focused{true};
std::array<bool, keyCount> pressedKeys{};
std::array<bool, keyCount> releasedKeys{};
std::array<bool, mouseButtonCount> pressedMouse{};
std::array<bool, mouseButtonCount> releasedMouse{};
float mouseDeltaX{};
float mouseDeltaY{};

bool validKey(KeyCode key) {
	const auto code = static_cast<int>(key);
	return code > SDL_SCANCODE_UNKNOWN && code < keyCount;
}

bool validMouse(MouseButton button) {
	const auto code = static_cast<int>(button);
	return code > 0 && code < mouseButtonCount;
}

void clearHeldInput() {
	const bool* state = SDL_GetKeyboardState(nullptr);
	for (int key = 0; key < keyCount; ++key) {
		if (state && state[key]) releasedKeys[key] = true;
	}
	for (int button = 1; button < mouseButtonCount; ++button) {
		if (SDL_GetMouseState(nullptr, nullptr) & SDL_BUTTON_MASK(button)) releasedMouse[button] = true;
	}
}
}

bool Input::isKeyDown(KeyCode key) {
	if (!active || !focused || !validKey(key)) return false;
	int count = 0;
	const bool* state = SDL_GetKeyboardState(&count);
	const auto code = static_cast<int>(key);
	return state && code < count && state[code];
}

bool Input::isKeyPressed(KeyCode key) {
	const auto code = static_cast<int>(key);
	return active && focused && validKey(key) && pressedKeys[code];
}

bool Input::isKeyReleased(KeyCode key) {
	const auto code = static_cast<int>(key);
	return active && focused && validKey(key) && releasedKeys[code];
}

bool Input::isMouseButtonDown(MouseButton button) {
	if (!active || !focused || !validMouse(button)) return false;
	return (SDL_GetMouseState(nullptr, nullptr) & SDL_BUTTON_MASK(static_cast<int>(button))) != 0;
}

bool Input::isMouseButtonPressed(MouseButton button) {
	const auto code = static_cast<int>(button);
	return active && focused && validMouse(button) && pressedMouse[code];
}

bool Input::isMouseButtonReleased(MouseButton button) {
	const auto code = static_cast<int>(button);
	return active && focused && validMouse(button) && releasedMouse[code];
}

Vector2 Input::mouseDelta() {
	return active && focused ? Vector2{mouseDeltaX, mouseDeltaY} : Vector2{};
}

bool Input::hasFocus() { return focused; }

float Input::getAxis(const std::string& name) {
	if (name == "Horizontal")
		return float(isKeyDown(KeyCode::D) || isKeyDown(KeyCode::ArrowRight)) -
			float(isKeyDown(KeyCode::A) || isKeyDown(KeyCode::ArrowLeft));
	if (name == "Vertical")
		return float(isKeyDown(KeyCode::W) || isKeyDown(KeyCode::ArrowUp)) -
			float(isKeyDown(KeyCode::S) || isKeyDown(KeyCode::ArrowDown));
	return 0.f;
}

bool Input::getButton(const std::string& name) {
	if (name == "Jump") return isKeyDown(KeyCode::Space);
	if (name == "Submit") return isKeyDown(KeyCode::Enter);
	if (name == "Cancel") return isKeyDown(KeyCode::Escape);
	if (name == "Fire1") return isMouseButtonDown(MouseButton::Left);
	return false;
}

bool Input::getButtonDown(const std::string& name) {
	if (name == "Jump") return isKeyPressed(KeyCode::Space);
	if (name == "Submit") return isKeyPressed(KeyCode::Enter);
	if (name == "Cancel") return isKeyPressed(KeyCode::Escape);
	if (name == "Fire1") return isMouseButtonPressed(MouseButton::Left);
	return false;
}

bool Input::getButtonUp(const std::string& name) {
	if (name == "Jump") return isKeyReleased(KeyCode::Space);
	if (name == "Submit") return isKeyReleased(KeyCode::Enter);
	if (name == "Cancel") return isKeyReleased(KeyCode::Escape);
	if (name == "Fire1") return isMouseButtonReleased(MouseButton::Left);
	return false;
}

void Input::beginFrame() {
	mouseDeltaX = mouseDeltaY = 0.f;
}

void Input::endFixedStep() {
	pressedKeys.fill(false);
	releasedKeys.fill(false);
	pressedMouse.fill(false);
	releasedMouse.fill(false);
}

void Input::keyEvent(uint16_t key, bool down) {
	if (key == SDL_SCANCODE_UNKNOWN || key >= keyCount) return;
	if (down) pressedKeys[key] = true;
	else releasedKeys[key] = true;
}

void Input::mouseButtonEvent(uint8_t button, bool down) {
	if (button == 0 || button >= mouseButtonCount) return;
	if (down) pressedMouse[button] = true;
	else releasedMouse[button] = true;
}

void Input::mouseMotion(float x, float y) {
	mouseDeltaX += x;
	mouseDeltaY += y;
}

void Input::setFocus(bool value) {
	if (focused == value) return;
	if (!value) clearHeldInput();
	focused = value;
	if (!focused) active = false;
}

void Input::setActive(bool value) {
	active = value && focused;
	if (!active) endFixedStep();
}
