#pragma once
#include "Mesh.h"
#include "Node.h"
#include "MeshDrawable.generated.h"

class MeshMaterial : public Component
{
public:
	SharedPtr<StandardMaterial> material;
};

// Static meshes participate in per-frame instancing after individual scene culling.
VibeClass()
class InstancedMeshDrawable : public Drawable
{
	GENERATED_BODY()
public:
	VibeFunction()
	virtual void setMesh(Mesh* mesh);
	VibeProperty({ Name: "mesh", Type: "Mesh*", Get: "GetMesh", Set: "setMesh", Optional: true, ScriptOnly: true });
	Mesh* GetMesh() const { return m_mesh; }
	void setOpacity(float v) { m_opacity = v; }
	float Opacity() const { return m_opacity; }
	void setInstancingEnabled(bool enabled) { m_instancing = enabled; }
	VibeFunction()
	AABB localBounds() const override;
	void draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket) override;

protected:
	SharedPtr<Mesh> m_mesh;

private:
	friend class MeshInstanceBatches;
	bool canInstance() const;
	uint32_t drawMesh(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj,
		RenderPassKind bucket, SDL_GPUBuffer* instances = nullptr, uint32_t offset = 0, uint32_t count = 1);
	float m_opacity = 1.f;
	bool m_instancing = true;
};
