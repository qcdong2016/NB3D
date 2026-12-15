#pragma once
#include "MeshDrawable.h"
#include "Skeleton.h"
#include "SkinMeshDrawable.generated.h"

VibeClass()
class SkinMeshDrawable : public MeshRenderer
{
	GENERATED_BODY()
public:
	VibeFunction()
	void setMesh(Mesh* mesh = nullptr);
	VibeFunction()
	void setMaterial(int slot, Material* material = nullptr) { assignMaterial(slot, material); }
	VibeFunction()
	Material* material(int slot) const { return assignedMaterial(slot); }
	VibeFunction()
	void clearMaterials() { m_materials.clear(); refreshRenderPasses(); }
	VibeFunction()
	Mesh* mesh() const { return m_mesh.get(); }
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
	SharedPtr<Skeleton> m_skeleton;
	std::vector<WeakPtr<Node>> m_joints;
	float m_tint[3] = { 1.f, 1.f, 1.f };
	bool m_blendSet = false;
	bool m_blend = false;
};
