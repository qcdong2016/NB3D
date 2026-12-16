#pragma once
#include "MeshRenderer.h"
#include "Skeleton.h"
#include "SkinnedMeshRenderer.generated.h"

VibeClass()
class SkinnedMeshRenderer : public MeshRenderer
{
	GENERATED_BODY()
public:
	void setMesh(Mesh* mesh = nullptr) override;
	VibeProperty({ Name: "skeleton", Type: "Skeleton*", Get: "skeleton", Set: "setSkeleton", Optional: true });
	VibeProperty({ Name: "joints", Type: "std::vector<Node*>", Get: "getJoints", Set: "setJointList", EditAnywhere: false });
	std::vector<Node*> getJoints() const;
	void setJointList(const std::vector<Node*>& joints) { setJoints(joints.data(), int(joints.size())); }
	VibeFunction()
	void setSkeleton(Skeleton* skeleton = nullptr) { m_skeleton = skeleton; }
	VibeFunction()
	Skeleton* skeleton() const { return m_skeleton.get(); }
	void setJoints(Node* const* joints, int count);
	VibeFunction()
	void setJoint(int index, Node* node = nullptr);
	VibeFunction()
	int jointCount() const { return int(m_joints.size()); }
	VibeFunction()
	Node* joint(int index) const { return index >= 0 && index < jointCount() ? m_joints[index].get() : nullptr; }
	void setTint(float r, float g, float b);
	void setBlend(bool on) { m_blendSet = true; m_blend = on; }
	VibeFunction()
	AABB localBounds() const override;
	AABB worldBounds() const override;
	void draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket) override;

protected:
	void onSceneSet(Scene* scene) override;

private:
	bool compatibleSkin() const;
	SharedPtr<Skeleton> m_skeleton;
	std::vector<WeakPtr<Node>> m_joints;
	float m_tint[3] = { 1.f, 1.f, 1.f };
	bool m_blendSet = false;
	bool m_blend = false;
};
