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
	~AnimationPlayer() override;
	VibeProperty({ Name: "clip", Type: "AnimationClip*", Get: "getClip", Set: "setClip", Optional: true });
	VibeProperty({ Name: "step", Type: "double", Get: "frameStep", Set: "setFrameStep", EditAnywhere: false });
	VibeProperty({ Name: "hold", Type: "double", Get: "frameHold", Set: "setFrameHold", EditAnywhere: false });
	VibeProperty({ Name: "targetNodes", Type: "std::vector<Node*>", Get: "getTargetNodes", Set: "setTargetNodes", EditAnywhere: false });
	VibeProperty({ Name: "targetBones", Type: "std::vector<double>", Get: "getTargetBones", Set: "setTargetBones", EditAnywhere: false });
	void setFrameHold(double hold);
	std::vector<Node*> getTargetNodes() const;
	void setTargetNodes(const std::vector<Node*>& nodes);
	std::vector<double> getTargetBones() const;
	void setTargetBones(const std::vector<double>& bones);
	AnimationClip* getClip() const { return m_clip.get(); }
	VibeFunction()
	void setClip(AnimationClip* clip = nullptr);
	VibeFunction()
	double duration() const { return m_clip ? m_clip->duration() : 0; }
	VibeFunction()
	void seek(double seconds);
	VibeFunction()
	void stopPose();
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
	VibeFunction()
	void clearClip() { setClip(nullptr); }
	VibeFunction()
	std::string clipPath() const { return m_clip ? m_clip->Path() : ""; }
	VibeFunction()
	double frameStep() const { return m_step; }
	VibeFunction()
	double frameHold() const { return m_hold; }
	VibeFunction()
	void setFrameStep(double step);
	VibeFunction()
	int targetCount() const { return int(m_targets.size()); }
	VibeFunction()
	Node* targetNode(int index) const;
	VibeFunction()
	double targetBone(int index) const;
	uint32_t tick() const;
	uint32_t count() const;

protected:
	void onSceneSet(Scene* scene) override;
	void onNodeSet(Node* node) override;

private:
	void applyTracks(double seconds);
	struct Target
	{
		WeakPtr<Node> node;
		uint32_t boneId = 0;
	};

	SharedPtr<AnimationClip> m_clip;
	std::vector<Target> m_targets;
	double m_clock = 0;
	uint32_t m_step = 40;
	uint32_t m_hold = 1;
};
