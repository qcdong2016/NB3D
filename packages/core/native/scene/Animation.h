#pragma once
#include "AnimationClip.h"
#include "Component.h"
#include <cstdint>
#include <string>
#include <vector>
#include "Animation.generated.h"

NB3DClass()
class AnimationPlayer : public Component
{
	GENERATED_BODY()
public:
	~AnimationPlayer() override;
	NB3DProperty({ Name: "clip", Type: "AnimationClip*", Get: "getClip", Set: "setClip", Optional: true });
	NB3DProperty({ Name: "step", Type: "double", Get: "frameStep", Set: "setFrameStep", EditAnywhere: false });
	NB3DProperty({ Name: "hold", Type: "double", Get: "frameHold", Set: "setFrameHold", EditAnywhere: false });
	NB3DProperty({ Name: "targetNodes", Type: "std::vector<Node*>", Get: "getTargetNodes", Set: "setTargetNodes", EditAnywhere: false });
	NB3DProperty({ Name: "targetBones", Type: "std::vector<double>", Get: "getTargetBones", Set: "setTargetBones", EditAnywhere: false });
	void setFrameHold(double hold);
	std::vector<Node*> getTargetNodes() const;
	void setTargetNodes(const std::vector<Node*>& nodes);
	std::vector<double> getTargetBones() const;
	void setTargetBones(const std::vector<double>& bones);
	AnimationClip* getClip() const { return m_clip.get(); }
	NB3DFunction()
	void setClip(AnimationClip* clip = nullptr);
	NB3DFunction()
	double duration() const { return m_clip ? m_clip->duration() : 0; }
	NB3DFunction()
	void seek(double seconds);
	NB3DFunction()
	void stopPose();
	void setStep(uint32_t step);
	void setHold(uint32_t hold);
	void advance(uint64_t ms);
	NB3DFunction()
	void restart();
	void setTargets(Node* const* nodes, const uint32_t* boneIds, int count);
	NB3DFunction()
	void apply();
	NB3DFunction()
	void setHold(int hold);
	NB3DFunction()
	void advance(double ms);
	NB3DFunction()
	void addTarget(Node* node, double boneId);
	NB3DFunction()
	void clearTargets();
	NB3DFunction()
	bool load(std::string path);
	NB3DFunction()
	void clearClip() { setClip(nullptr); }
	NB3DFunction()
	std::string clipPath() const { return m_clip ? m_clip->Path() : ""; }
	NB3DFunction()
	double frameStep() const { return m_step; }
	NB3DFunction()
	double frameHold() const { return m_hold; }
	NB3DFunction()
	void setFrameStep(double step);
	NB3DFunction()
	int targetCount() const { return int(m_targets.size()); }
	NB3DFunction()
	Node* targetNode(int index) const;
	NB3DFunction()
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
