#include "InputRouter.h"

namespace {
unsigned buttonIndex(uint8_t button)
{
	switch (button)
	{
	case SDL_BUTTON_LEFT: return unsigned(MouseButton::Left);
	case SDL_BUTTON_RIGHT: return unsigned(MouseButton::Right);
	case SDL_BUTTON_MIDDLE: return unsigned(MouseButton::Middle);
	case SDL_BUTTON_X1: return unsigned(MouseButton::X1);
	case SDL_BUTTON_X2: return unsigned(MouseButton::X2);
	default: return 0xff;
	}
}
}

InputRouter::~InputRouter()
{
	routeTo({});
}

void InputRouter::beginFrame()
{
	if (context_) context_->beginFrame();
}

void InputRouter::setWindowFocus(bool focused)
{
	focused_ = focused;
	if (!focused) routeTo({});
}

bool InputRouter::routeTo(InputTarget target)
{
	if (!focused_ || !target.context || !target.context->getEnabled()) target = {};
	bounds_ = target.bounds;
	if (target.context == context_.get() && target.surface == surface_ && (!context_ || context_->hasFocus())) return false;
	if (context_) context_->setFocus(false);
	context_.reset(target.context);
	surface_ = target.surface;
	if (context_) context_->setFocus(true);
	return true;
}

bool InputRouter::capturesPointer() const
{
	return context_ && context_->buttons_.any();
}

void InputRouter::dispatch(const SDL_Event& event, bool handled)
{
	auto* input = context_.get();
	if (!input || !input->hasFocus()) return;
	// Always drain releases, even when a control consumed the matching up event.
	if (event.type == SDL_EVENT_KEY_UP) return input->keyEvent(event.key.scancode, false);
	if (event.type == SDL_EVENT_MOUSE_BUTTON_UP) input->buttonEvent(buttonIndex(event.button.button), false);
	if (handled) return;
	auto local = [&](float x, float y) {
		const auto size = input->renderSize_;
		const float sx = size.x > 0 && bounds_.w > 0 ? size.x / bounds_.w : 1.f;
		const float sy = size.y > 0 && bounds_.h > 0 ? size.y / bounds_.h : 1.f;
		input->position_ = {(x - bounds_.x) * sx, (bounds_.y + bounds_.h - y) * sy};
	};
	switch (event.type)
	{
	case SDL_EVENT_KEY_DOWN:
		if (!event.key.repeat) input->keyEvent(event.key.scancode, true);
		break;
	case SDL_EVENT_MOUSE_BUTTON_DOWN:
	case SDL_EVENT_MOUSE_BUTTON_UP:
		local(event.button.x, event.button.y);
		if (event.button.down) input->buttonEvent(buttonIndex(event.button.button), true);
		break;
	case SDL_EVENT_MOUSE_MOTION:
		local(event.motion.x, event.motion.y);
		input->motion(event.motion.xrel, event.motion.yrel);
		break;
	case SDL_EVENT_MOUSE_WHEEL:
	{
		local(event.wheel.mouse_x, event.wheel.mouse_y);
		const float sign = event.wheel.direction == SDL_MOUSEWHEEL_FLIPPED ? -1.f : 1.f;
		input->scroll(sign * event.wheel.x, sign * event.wheel.y);
		break;
	}
	}
}
