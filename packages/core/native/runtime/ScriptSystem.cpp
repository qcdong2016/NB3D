#include "ScriptSystem.h"
#include "Profiler.h"

void ScriptSystem::onUpdate(Game&, UpdatePhase phase, double dt)
{
	NB3D_PROFILE_SCOPE(Scripts);
	auto& callback = phase == UpdatePhase::PreFixedUpdate ? fixedUpdate : update;
	if (callback) callback(dt);
}
