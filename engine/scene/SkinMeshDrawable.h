#pragma once
#include "MeshDrawable.h"
#include "SkinMeshDrawable.generated.h"

VibeClass()
class SkinMeshDrawable : public Drawable
{
	GENERATED_BODY()
public:
	VibeFunction()
	void setMesh(Mesh* mesh);
	void setInverseBindposes(InverseBindposes* poses);
	void setJoints(Node* const* joints, int count);
	VibeFunction()
	void setJoint(int index, Node* node);
	void setTint(float r, float g, float b);
	void setBlend(bool on) { m_blendSet = true; m_blend = on; }
	VibeFunction()
	AABB localBounds() const override;
	void draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket) override;

private:
	SharedPtr<Mesh> m_mesh;
	SharedPtr<InverseBindposes> m_inverseBindposes;
	std::vector<Node*> m_joints;
	float m_tint[3] = { 1.f, 1.f, 1.f };
	bool m_blendSet = false;
	bool m_blend = false;
};
