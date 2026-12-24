#pragma once
#include "MeshRenderer.h"
#include "Node.h"
#include "StaticMeshRenderer.generated.h"

// Static meshes participate in per-frame instancing after individual scene culling.
NB3DClass()
class StaticMeshRenderer : public MeshRenderer
{
	GENERATED_BODY()
public:
	void setOpacity(float v) { m_opacity = v; }
	float lodCoverage() const { return m_lodCoverage; }
	float Opacity() const { return m_opacity; }
	void setInstancingEnabled(bool enabled) { m_instancing = enabled; }
	NB3DFunction()
	AABB localBounds() const override;
	void draw(RenderView& renderView, SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket, const RenderItem& item) override;

protected:
	float m_lodCoverage = 1.f;

private:
	friend class MeshInstanceBatches;
	bool canInstance(const RenderItem& item) const;
	RenderPassKind renderPass(const Material* material) const override;
	uint32_t drawMesh(RenderView& renderView, SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj,
		RenderPassKind bucket, const RenderItem& item, SDL_GPUBuffer* instances = nullptr, uint32_t offset = 0, uint32_t count = 1);
	float m_opacity = 1.f;
	bool m_instancing = true;
};
