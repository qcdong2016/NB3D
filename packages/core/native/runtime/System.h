#pragma once

class Game;
class Node;

enum class ContactKind { CollisionEnter, CollisionExit, TriggerEnter, TriggerExit };
enum class UpdatePhase { PreFixedUpdate, FixedUpdate, PostFixedUpdate, PreUpdate, Update, PostUpdate, PreRender, Count };

class System
{
public:
	virtual ~System() = default;
	virtual void onStart(Game&) {}
	virtual void onPause(Game&) {}
	virtual void onResume(Game&) {}
	virtual void onUpdate(Game&, UpdatePhase, double) {}
	virtual void onContact(ContactKind, Node*, Node*) {}
	virtual void onStop(Game&, bool) {}
	virtual void onRelease(Game&) {}
};
