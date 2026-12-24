#pragma once
#include "Component.h"
#include "GpuObjects.h"
#include "Shader.h"
#include "math_types.hpp"
#include <vector>
#include "DebugRenderer.generated.h"

class Scene;

NB3DClass()
class DebugRenderer : public Drawable
{
	GENERATED_BODY()
public:
	~DebugRenderer() override;
	bool init(SDL_GPUDevice* device, SDL_GPUTextureFormat color);
	void shutdown();
	void clear();
	NB3DFunction()
	void setPersistent(bool enabled) { m_persistent = enabled; }
	NB3DFunction()
	void addLine(const Vector3& a, const Vector3& b, const Color& color, bool depthTest = true);
	NB3DFunction()
	void addTriangle(const Vector3& a, const Vector3& b, const Vector3& c, const Color& color, bool depthTest = true);
	NB3DFunction()
	void addBox(const Vector3& mn, const Vector3& mx, const Color& color, bool depthTest = true);
	void addBox(const AABB& box, const Color& color, bool depthTest = true);
	NB3DFunction()
	void addGrid(float half, float step = 1.f, const Color& color = Color::bytes(48, 48, 48), bool depthTest = true);
	NB3DFunction()
	void addAdaptiveGrid(const Vector3& eye, float range, const Color& color);
	NB3DFunction()
	void addAxes(float length, bool depthTest = true);
	void draw(RenderView& renderView, SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket, const RenderItem& item) override;

private:
	struct V
	{
		float x, y, z, r, g, b, a;
	};
	void onSceneSet(Scene* scene) override;
	void push(std::vector<V>& dst, const Vector3& p, const Color& c);
	void flush(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, std::vector<V>& verts, SDL_GPUGraphicsPipeline* pipe, SharedPtr<GpuBuffer>& buf, bool lines, float gridRange = 0.f);

	SDL_GPUDevice* m_device = nullptr;
	SDL_GPUTextureFormat m_format = SDL_GPU_TEXTUREFORMAT_INVALID;
	bool m_ready = false;
	bool m_persistent = false;
	SharedPtr<Shader> m_vs;
	SharedPtr<Shader> m_fs;
	float m_gridRange = 0.f;
	std::vector<V> m_grid;
	SharedPtr<GpuPipeline> m_gridPipe;
	SharedPtr<GpuBuffer> m_gridVB;
	SharedPtr<GpuPipeline> m_line;
	SharedPtr<GpuPipeline> m_lineNoDepth;
	SharedPtr<GpuPipeline> m_tri;
	SharedPtr<GpuPipeline> m_triNoDepth;
	SharedPtr<GpuBuffer> m_lineVB;
	SharedPtr<GpuBuffer> m_lineNoDepthVB;
	SharedPtr<GpuBuffer> m_triVB;
	SharedPtr<GpuBuffer> m_triNoDepthVB;
	std::vector<V> m_lines;
	std::vector<V> m_linesNoDepth;
	std::vector<V> m_tris;
	std::vector<V> m_trisNoDepth;
};

SharedPtr<Node> debugMount(Scene* scene, SDL_GPUDevice* device, SDL_GPUTextureFormat fmt);
