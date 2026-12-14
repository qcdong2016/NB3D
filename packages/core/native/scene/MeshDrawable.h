#pragma once
#include "MeshRenderer.h"
#include "Node.h"
#include "MeshDrawable.generated.h"

// Static meshes participate in per-frame instancing after individual scene culling.
VibeClass()
class InstancedMeshDrawable : public MeshRenderer
{
	GENERATED_BODY()
public:
	VibeFunction()
	virtual void setMesh(Mesh* mesh = nullptr);
	VibeFunction()
	void setMaterial(int slot, Material* material = nullptr) { assignMaterial(slot, material); }
	VibeFunction()
	Material* material(int slot) const { return assignedMaterial(slot); }
	VibeFunction()
	void clearMaterials() { m_materials.clear(); refreshRenderPasses(); }
	VibeProperty({ Name: "mesh", Type: "Mesh*", Get: "GetMesh", Set: "setMesh", Optional: true, ScriptOnly: true });
	Mesh* GetMesh() const { return m_mesh; }
	void setOpacity(float v) { m_opacity = v; }
	float Opacity() const { return m_opacity; }
	void setInstancingEnabled(bool enabled) { m_instancing = enabled; }
	VibeFunction()
	AABB localBounds() const override;
	void draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket) override;

private:
	friend class MeshInstanceBatches;
	bool canInstance() const;
	RenderPassKind renderPass(const Material* material) const override;
	uint32_t drawMesh(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj,
		RenderPassKind bucket, SDL_GPUBuffer* instances = nullptr, uint32_t offset = 0, uint32_t count = 1);
	float m_opacity = 1.f;
	bool m_instancing = true;
};
