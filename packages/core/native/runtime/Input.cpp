#include "Input.h"
#include "App.h"

namespace {
const InputContext& defaultInput()
{
	static const InputContext inactive;
	const auto* input = App::get()->defaultInput();
	return input ? *input : inactive;
}
}

InputContext::InputContext()
{
	bindKey("Horizontal", KeyCode::D);
	bindKey("Horizontal", KeyCode::ArrowRight);
	bindKey("Horizontal", KeyCode::A, true);
	bindKey("Horizontal", KeyCode::ArrowLeft, true);
	bindKey("Vertical", KeyCode::W);
	bindKey("Vertical", KeyCode::ArrowUp);
	bindKey("Vertical", KeyCode::S, true);
	bindKey("Vertical", KeyCode::ArrowDown, true);
	bindKey("Jump", KeyCode::Space);
	bindKey("Submit", KeyCode::Enter);
	bindKey("Cancel", KeyCode::Escape);
	bindMouseButton("Fire1", MouseButton::Left);
}

void InputContext::bindKey(const std::string& name, KeyCode key, bool negative)
{
	if (name.empty() || !unsigned(key) || unsigned(key) >= keys_.size()) return;
	auto& action = actions_[name];
	(negative ? action.negative : action.positive).keys.set(unsigned(key));
	action.held |= keys_[unsigned(key)];
}

void InputContext::bindMouseButton(const std::string& name, MouseButton button, bool negative)
{
	if (name.empty() || unsigned(button) >= buttons_.size()) return;
	auto& action = actions_[name];
	(negative ? action.negative : action.positive).buttons.set(unsigned(button));
	action.held |= buttons_[unsigned(button)];
}

void InputContext::clearBindings(const std::string& name)
{
	actions_.erase(name);
}

void InputContext::updateActions()
{
	// Multiple controls bound to one action produce one press and one final release.
	for (auto& [name, action] : actions_)
	{
		const bool down = action.positive.held(keys_, buttons_) || action.negative.held(keys_, buttons_);
		if (down == action.held) continue;
		action.held = down;
		if (down) action.frame.down = action.fixed.down = true;
		else action.frame.up = action.fixed.up = true;
	}
}

void InputContext::beginFrame()
{
	frame_ = {};
	for (auto& [name, action] : actions_) action.frame = {};
}

void InputContext::endFixedStep()
{
	fixed_ = {};
	fixedStep_ = false;
	for (auto& [name, action] : actions_) action.fixed = {};
}

void InputContext::setEnabled(bool enabled)
{
	enabled_ = enabled;
	if (!enabled) setFocus(false);
}

void InputContext::setFocus(bool focused)
{
	focused_ = focused && enabled_;
	if (focused_) return;
	keys_.reset();
	buttons_.reset();
	position_ = {};
	beginFrame();
	endFixedStep();
	for (auto& [name, action] : actions_) action.held = false;
}

void InputContext::keyEvent(unsigned key, bool down)
{
	if (!key || key >= keys_.size() || keys_[key] == down) return;
	keys_[key] = down;
	updateActions();
	for (auto* changes : {&frame_, &fixed_})
		(down ? changes->pressed : changes->released).set(key);
}

void InputContext::buttonEvent(unsigned button, bool down)
{
	if (button >= buttons_.size() || buttons_[button] == down) return;
	buttons_[button] = down;
	updateActions();
	for (auto* changes : {&frame_, &fixed_})
		(down ? changes->clicked : changes->lifted).set(button);
}

void InputContext::motion(float x, float y)
{
	for (auto* changes : {&frame_, &fixed_})
	{
		changes->motion.x += x;
		changes->motion.y += y;
	}
}

void InputContext::scroll(float x, float y)
{
	for (auto* changes : {&frame_, &fixed_})
	{
		changes->scroll.x += x;
		changes->scroll.y += y;
	}
}

bool InputContext::isKeyDown(KeyCode key) const
{
	const auto code = unsigned(key);
	return code < keys_.size() && keys_[code];
}

bool InputContext::isKeyPressed(KeyCode key) const
{
	const auto code = unsigned(key);
	return code < keys_.size() && changes().pressed[code];
}

bool InputContext::isKeyReleased(KeyCode key) const
{
	const auto code = unsigned(key);
	return code < keys_.size() && changes().released[code];
}

bool InputContext::isMouseButtonDown(MouseButton button) const
{
	const auto code = unsigned(button);
	return code < buttons_.size() && buttons_[code];
}

bool InputContext::isMouseButtonPressed(MouseButton button) const
{
	const auto code = unsigned(button);
	return code < buttons_.size() && changes().clicked[code];
}

bool InputContext::isMouseButtonReleased(MouseButton button) const
{
	const auto code = unsigned(button);
	return code < buttons_.size() && changes().lifted[code];
}

Vector2 InputContext::mouseDelta() const { return changes().motion; }
Vector2 InputContext::mousePosition() const { return position_; }
Vector2 InputContext::mouseScrollDelta() const { return changes().scroll; }
bool InputContext::hasFocus() const { return focused_; }

float InputContext::getAxis(const std::string& name) const
{
	const auto it = actions_.find(name);
	if (it != actions_.end())
	{
		const auto& action = it->second;
		return float(action.positive.held(keys_, buttons_)) - float(action.negative.held(keys_, buttons_));
	}
	if (name == "Mouse X") return mouseDelta().x;
	if (name == "Mouse Y") return -mouseDelta().y;
	if (name == "Mouse ScrollWheel") return mouseScrollDelta().y;
	return 0.f;
}

bool InputContext::getButton(const std::string& name) const
{
	const auto it = actions_.find(name);
	return it != actions_.end() && it->second.held;
}

bool InputContext::getButtonDown(const std::string& name) const
{
	const auto it = actions_.find(name);
	return it != actions_.end() && (fixedStep_ ? it->second.fixed : it->second.frame).down;
}

bool InputContext::getButtonUp(const std::string& name) const
{
	const auto it = actions_.find(name);
	return it != actions_.end() && (fixedStep_ ? it->second.fixed : it->second.frame).up;
}

bool InputContext::getKey(KeyCode key) const { return isKeyDown(key); }
bool InputContext::getKeyDown(KeyCode key) const { return isKeyPressed(key); }
bool InputContext::getKeyUp(KeyCode key) const { return isKeyReleased(key); }
bool InputContext::getMouseButton(int button) const { return unsigned(button) < buttons_.size() && buttons_[button]; }
bool InputContext::getMouseButtonDown(int button) const { return unsigned(button) < buttons_.size() && changes().clicked[button]; }
bool InputContext::getMouseButtonUp(int button) const { return unsigned(button) < buttons_.size() && changes().lifted[button]; }

bool Input::isKeyDown(KeyCode key) { return defaultInput().isKeyDown(key); }
bool Input::isKeyPressed(KeyCode key) { return defaultInput().isKeyPressed(key); }
bool Input::isKeyReleased(KeyCode key) { return defaultInput().isKeyReleased(key); }
bool Input::isMouseButtonDown(MouseButton button) { return defaultInput().isMouseButtonDown(button); }
bool Input::isMouseButtonPressed(MouseButton button) { return defaultInput().isMouseButtonPressed(button); }
bool Input::isMouseButtonReleased(MouseButton button) { return defaultInput().isMouseButtonReleased(button); }
Vector2 Input::mouseDelta() { return defaultInput().mouseDelta(); }
Vector2 Input::mousePosition() { return defaultInput().mousePosition(); }
Vector2 Input::mouseScrollDelta() { return defaultInput().mouseScrollDelta(); }
bool Input::hasFocus() { return defaultInput().hasFocus(); }
float Input::getAxis(const std::string& name) { return defaultInput().getAxis(name); }
bool Input::getButton(const std::string& name) { return defaultInput().getButton(name); }
bool Input::getButtonDown(const std::string& name) { return defaultInput().getButtonDown(name); }
bool Input::getButtonUp(const std::string& name) { return defaultInput().getButtonUp(name); }
bool Input::getKey(KeyCode key) { return defaultInput().getKey(key); }
bool Input::getKeyDown(KeyCode key) { return defaultInput().getKeyDown(key); }
bool Input::getKeyUp(KeyCode key) { return defaultInput().getKeyUp(key); }
bool Input::getMouseButton(int button) { return defaultInput().getMouseButton(button); }
bool Input::getMouseButtonDown(int button) { return defaultInput().getMouseButtonDown(button); }
bool Input::getMouseButtonUp(int button) { return defaultInput().getMouseButtonUp(button); }
