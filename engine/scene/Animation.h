#pragma once
#include "AnimationClip.h"
#include "Component.h"
#include <cstdint>
#include <string>
#include <vector>
#include "Animation.generated.h"

VibeClass()
class AnimationPlayer : public Component
{
	GENERATED_BODY()
public:
	void setClip(AnimationClip* clip);
	void setStep(uint32_t step);
	void setHold(uint32_t hold);
	void advance(uint64_t ms);
	VibeFunction()
	void restart();
	void setTargets(Node* const* nodes, const uint32_t* boneIds, int count);
	VibeFunction()
	void apply();
	VibeFunction()
	void setHold(int hold);
	VibeFunction()
	void advance(double ms);
	VibeFunction()
	void addTarget(Node* node, double boneId);
	VibeFunction()
	void clearTargets();
	VibeFunction()
	bool load(std::string path);
	uint32_t tick() const;
	uint32_t count() const;

private:
	struct Target
	{
		Node* node = nullptr;
		uint32_t boneId = 0;
	};

	SharedPtr<AnimationClip> m_clip;
	std::vector<Target> m_targets;
	uint64_t m_clock = 0;
	uint32_t m_step = 40;
	uint32_t m_hold = 1;
};
