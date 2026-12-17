#pragma once

#include <cstdint>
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

VibeClass({ EditorHidden: true })
class Input
{
	GENERATED_BODY()
public:
	VibeFunction()
	static bool isKeyDown(KeyCode key);
	static void setActive(bool active);
};
