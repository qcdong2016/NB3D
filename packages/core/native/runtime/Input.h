#pragma once

#include <cstdint>
#include <string>
#include "math_types.hpp"
#include "Input.generated.h"

VibeEnum()
enum class KeyCode : uint16_t
{
	A = 4, B, C, D, E, F, G, H, I, J, K, L, M,
	N, O, P, Q, R, S, T, U, V, W, X, Y, Z,
	Digit1 = 30, Digit2, Digit3, Digit4, Digit5, Digit6, Digit7, Digit8, Digit9, Digit0,
	Enter = 40, Escape, Backspace, Tab, Space,
	Minus, Equals, LeftBracket, RightBracket, Backslash, NonUsHash, Semicolon, Apostrophe, Grave,
	Comma, Period, Slash, CapsLock,
	F1 = 58, F2, F3, F4, F5, F6, F7, F8, F9, F10, F11, F12,
	PrintScreen = 70, ScrollLock, Pause, Insert, Home, PageUp, Delete, End, PageDown,
	ArrowRight = 79, ArrowLeft, ArrowDown, ArrowUp,
	NumLock = 83, KeypadDivide, KeypadMultiply, KeypadMinus, KeypadPlus, KeypadEnter,
	Keypad1 = 89, Keypad2, Keypad3, Keypad4, Keypad5, Keypad6, Keypad7, Keypad8, Keypad9, Keypad0,
	KeypadPeriod,
	LeftControl = 224, LeftShift, LeftAlt, LeftMeta, RightControl, RightShift, RightAlt, RightMeta,
};

VibeEnum()
enum class MouseButton : uint8_t
{
	Left = 1, Middle, Right, X1, X2,
};

VibeClass({ EditorHidden: true })
class Input
{
	GENERATED_BODY()
public:
	VibeFunction()
	static bool isKeyDown(KeyCode key);
	VibeFunction()
	static bool isKeyPressed(KeyCode key);
	VibeFunction()
	static bool isKeyReleased(KeyCode key);
	VibeFunction()
	static bool isMouseButtonDown(MouseButton button);
	VibeFunction()
	static bool isMouseButtonPressed(MouseButton button);
	VibeFunction()
	static bool isMouseButtonReleased(MouseButton button);
	VibeFunction()
	static Vector2 mouseDelta();
	VibeFunction()
	static bool hasFocus();
	VibeFunction()
	static float getAxis(const std::string& name);
	VibeFunction()
	static bool getButton(const std::string& name);
	VibeFunction()
	static bool getButtonDown(const std::string& name);
	VibeFunction()
	static bool getButtonUp(const std::string& name);
	static void setActive(bool active);
	static void beginFrame();
	VibeFunction()
	static void endFixedStep();
	static void keyEvent(uint16_t key, bool down);
	static void mouseButtonEvent(uint8_t button, bool down);
	static void mouseMotion(float x, float y);
	static void setFocus(bool focused);
};
