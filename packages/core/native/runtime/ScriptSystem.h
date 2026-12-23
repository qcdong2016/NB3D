#pragma once

#include "System.h"
#include <functional>

class ScriptSystem final : public System
{
public:
	std::function<void()> start;
	std::function<void()> stop;
	std::function<void(double)> fixedUpdate;
	std::function<void(double)> update;
	std::function<void(ContactKind, Node*, Node*)> contact;

	void onStart(Game&) override { if (start) start(); }
	void onStop(Game&, bool) override { if (stop) stop(); }
	void onContact(ContactKind kind, Node* a, Node* b) override
	{
		if (contact) contact(kind, a, b);
	}
	void onUpdate(Game&, UpdatePhase phase, double dt) override;
};
