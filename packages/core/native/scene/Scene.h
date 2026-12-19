#pragma once
#include "PipelineCache.h"
#include "MeshInstanceBatches.h"
#include "Node.h"
#include "RenderPass.h"
#include <SDL3/SDL_gpu.h>
#include <vector>

class Camera;
class DirectionalLight;
class PointLight;
class SpotLight;
class AmbientLight;
class Bvh;
class Drawable;
class SkinnedMeshRenderer;
class ParticleSystem;

class Scene : public Node
{
public:
	// Changes contain only IDs and values. A subscriber can consume them after a
	// mutation finishes, without keeping removed nodes alive or reentering the graph.
	struct Change
	{
		uint64_t node;
		const char* kind;
		int index = -1;
		std::string field;
		int destination = -1;
	};
	struct Observer
	{
		uint64_t target{};
		std::vector<Change> pending;
	};
	Observer* observer = nullptr;

	Scene();
	~Scene() override;
	Node* root() { return this; }
		Bvh* tree() const { return m_bvh; }
		Bvh* volumes() const { return m_volumes; }
	void noteMoved(Node* n);
	void updateParticles(double seconds);
	void addRenderPreparation(Component* component);
	void removeRenderPreparation(Component* component);
	void setPipelineCache(PipelineCache* p) { m_pipeline = p; }
	PipelineCache* getPipelineCache() const { return m_pipeline; }
	void setLitAlphaDepth(bool v) { m_litAlphaDepth = v; }
	bool litAlphaDepth() const { return m_litAlphaDepth; }
	void SetSkinBlend(bool blend)
	{
		m_skinBlendOn = true;
		m_skinBlend = blend;
	}
	void ClearSkinBlend() { m_skinBlendOn = false; }
	bool skinBlend(RenderPassKind bucket) const
	{
		return m_skinBlendOn ? m_skinBlend : bucket == RenderPassKind::Transparent;
	}
	void prepare(const Vector3& eye);
	const MeshInstanceStats& meshInstanceStats() const { return m_instances.stats(); }
	void draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& vp, RenderPassKind bucket);
	bool render(SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd, SDL_GPUTexture* color,
		SDL_GPUTexture* depth, uint32_t w, uint32_t h, Camera* cam);
	const std::vector<DirectionalLight*>& Directionals() const { return m_dir; }
	const std::vector<PointLight*>& Points() const { return m_point; }
	const std::vector<SpotLight*>& Spots() const { return m_spot; }
	const std::vector<AmbientLight*>& Ambients() const { return m_ambient; }
	const Vector3& Eye() const { return m_eye; }
	const float* gpuLight() const { return m_gpuLight; }
	void setFrustum(const Matrix& vp);
	bool sees(const AABB& box) const;
	bool includes(const Node* node) const { return node && (m_cullingMask & (1u << node->layer())); }

private:
	friend class DirectionalLight;
	friend class PointLight;
	friend class SpotLight;
	friend class AmbientLight;
	friend class SkinnedMeshRenderer;
	friend class ParticleSystem;
	std::vector<ParticleSystem*> m_particles;
	void addDirectional(DirectionalLight* l);
	void removeDirectional(DirectionalLight* l);
	void addPoint(PointLight* l);
	void removePoint(PointLight* l);
	void addSpot(SpotLight* l);
	void removeSpot(SpotLight* l);
	void addAmbient(AmbientLight* l);
	void removeAmbient(AmbientLight* l);
	void addSkinnedRenderer(SkinnedMeshRenderer* drawable);
	void removeSkinnedRenderer(SkinnedMeshRenderer* drawable);
	void sort();
	void collectVisible(Camera* camera = nullptr);

	PipelineCache* m_pipeline = nullptr;
	bool m_litAlphaDepth = true;
	bool m_skinBlendOn = false;
	bool m_skinBlend = false;
		Bvh* m_bvh = nullptr;
		Bvh* m_volumes = nullptr;
	std::vector<Drawable*> m_visible;
	MeshInstanceBatches m_instances;
	std::vector<DirectionalLight*> m_dir;
	std::vector<PointLight*> m_point;
	std::vector<SpotLight*> m_spot;
	std::vector<AmbientLight*> m_ambient;
	std::vector<Component*> m_renderPreparation;
	std::vector<SkinnedMeshRenderer*> m_skinned;
	Vector3 m_eye{ 0.f, 0.f, 0.f };
	float m_gpuLight[12]{};
	vec4 m_frustum[6]{};
	uint32_t m_cullingMask = ~0u;
	bool m_sorted = false;
};
