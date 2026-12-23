#pragma once

#include <functional>
#include <vector>

class Camera;
class Node;
class Scene;

struct PlayCallbacks
{
	std::function<void(double)> fixedUpdate;
	std::function<void(double)> update;
	std::function<void(const char*, Node*, Node*)> contact;
};

// Packages register once at boot. Separate phases keep simulation order independent
// of dependency order (navigation depends on physics but drives it before each step).
struct PlaySystems
{
	static constexpr double fixedDelta = 1.0 / 60.0;
	std::vector<void (*)(Node*, Camera*)> start;
	std::vector<void (*)(Node*, bool)> pause;
	std::vector<void (*)(Node*, double)> beforePhysics;
	std::vector<void (*)(Node*, double, const PlayCallbacks&)> fixedUpdate;
	std::vector<void (*)(Scene*, double)> renderUpdate;
	std::vector<void (*)(Camera*)> update;
	std::vector<void (*)(Node*, bool)> stop;
	std::vector<void (*)(Node*)> release;
};
