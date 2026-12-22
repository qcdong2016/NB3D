#pragma once

#include "Ptr.h"
#include <bitset>
#include <cstdint>
#include <string>
#include <unordered_map>
#include "math_types.hpp"
#include "Input.generated.h"

NB3DEnum()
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

NB3DEnum()
enum class MouseButton : uint8_t
{
	Left = 0, Right, Middle, X1, X2,
};

// One context per viewport, including views sharing the same scene.
NB3DClass({ EditorHidden: true, Constructible: false })
class InputContext : public RefCounted
{
	GENERATED_BODY()
public:
	InputContext();
	NB3DFunction()
	void bindKey(const std::string& name, KeyCode key, bool negative = false);
	NB3DFunction()
	void bindMouseButton(const std::string& name, MouseButton button, bool negative = false);
	NB3DFunction()
	void clearBindings(const std::string& name);
	NB3DFunction()
	void setEnabled(bool enabled);
	NB3DFunction()
	bool getEnabled() const { return enabled_; }
	NB3DFunction()
	bool isKeyDown(KeyCode key) const;
	NB3DFunction()
	bool isKeyPressed(KeyCode key) const;
	NB3DFunction()
	bool isKeyReleased(KeyCode key) const;
	NB3DFunction()
	bool isMouseButtonDown(MouseButton button) const;
	NB3DFunction()
	bool isMouseButtonPressed(MouseButton button) const;
	NB3DFunction()
	bool isMouseButtonReleased(MouseButton button) const;
	NB3DFunction()
	Vector2 mouseDelta() const;
	NB3DFunction()
	Vector2 mousePosition() const;
	NB3DFunction()
	Vector2 mouseScrollDelta() const;
	NB3DFunction()
	bool hasFocus() const;
	NB3DFunction()
	float getAxis(const std::string& name) const;
	NB3DFunction()
	bool getButton(const std::string& name) const;
	NB3DFunction()
	bool getButtonDown(const std::string& name) const;
	NB3DFunction()
	bool getButtonUp(const std::string& name) const;
	NB3DFunction()
	bool getKey(KeyCode key) const;
	NB3DFunction()
	bool getKeyDown(KeyCode key) const;
	NB3DFunction()
	bool getKeyUp(KeyCode key) const;
	NB3DFunction()
	bool getMouseButton(int button) const;
	NB3DFunction()
	bool getMouseButtonDown(int button) const;
	NB3DFunction()
	bool getMouseButtonUp(int button) const;

	void beginFixedStep() { fixedStep_ = true; }
	void endFixedStep();

private:
	friend class InputRouter;
	friend class Viewport;
	Vector2 renderSize_{};
	using Keys = std::bitset<512>;
	using Buttons = std::bitset<5>;
	struct Controls
	{
		Keys keys;
		Buttons buttons;
		bool held(const Keys& k, const Buttons& b) const { return (keys & k).any() || (buttons & b).any(); }
	};
	struct Edges { bool down{}, up{}; };
	struct Action
	{
		Controls positive, negative;
		Edges frame, fixed;
		bool held{};
	};
	std::unordered_map<std::string, Action> actions_;
	void updateActions();
	void beginFrame();
	struct Changes
	{
		Keys pressed, released;
		Buttons clicked, lifted;
		Vector2 motion{}, scroll{};
	};
	const Changes& changes() const { return fixedStep_ ? fixed_ : frame_; }
	void setFocus(bool focused);
	void keyEvent(unsigned key, bool down);
	void buttonEvent(unsigned button, bool down);
	void motion(float x, float y);
	void scroll(float x, float y);

	bool enabled_{true};
	bool focused_{};
	bool fixedStep_{};
	Keys keys_;
	Buttons buttons_;
	Vector2 position_{};
	// Fixed ticks can run zero or several times per rendered frame.
	Changes frame_, fixed_;
};

// Default host view. Each hosted script module gets its own viewport's InputContext.
NB3DClass({ EditorHidden: true })
class Input
{
	GENERATED_BODY()
public:
	NB3DFunction()
	static bool isKeyDown(KeyCode key);
	NB3DFunction()
	static bool isKeyPressed(KeyCode key);
	NB3DFunction()
	static bool isKeyReleased(KeyCode key);
	NB3DFunction()
	static bool isMouseButtonDown(MouseButton button);
	NB3DFunction()
	static bool isMouseButtonPressed(MouseButton button);
	NB3DFunction()
	static bool isMouseButtonReleased(MouseButton button);
	NB3DFunction()
	static Vector2 mouseDelta();
	NB3DFunction()
	static Vector2 mousePosition();
	NB3DFunction()
	static Vector2 mouseScrollDelta();
	NB3DFunction()
	static bool hasFocus();
	NB3DFunction()
	static float getAxis(const std::string& name);
	NB3DFunction()
	static bool getButton(const std::string& name);
	NB3DFunction()
	static bool getButtonDown(const std::string& name);
	NB3DFunction()
	static bool getButtonUp(const std::string& name);
	NB3DFunction()
	static bool getKey(KeyCode key);
	NB3DFunction()
	static bool getKeyDown(KeyCode key);
	NB3DFunction()
	static bool getKeyUp(KeyCode key);
	NB3DFunction()
	static bool getMouseButton(int button);
	NB3DFunction()
	static bool getMouseButtonDown(int button);
	NB3DFunction()
	static bool getMouseButtonUp(int button);
};
