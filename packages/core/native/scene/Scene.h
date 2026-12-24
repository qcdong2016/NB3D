#pragma once
#include "Environment.h"
#include "Light.h"
#include "ShadowAtlas.h"
#include "PipelineCache.h"
#include "MeshInstanceBatches.h"
#include "Node.h"
#include "RenderPass.h"
#include <SDL3/SDL_gpu.h>
#include <array>
#include <vector>
#include <unordered_map>

class Camera;
class PostProcess;
class DirectionalLight;
class PointLight;
class SpotLight;
class Bvh;
class Drawable;
class SkinnedMeshRenderer;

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
	void updateRenderComponents(double seconds);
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
		SDL_GPUTexture* depth, uint32_t w, uint32_t h, Camera* cam, PostProcess& post);
	const std::vector<DirectionalLight*>& Directionals() const { return m_dir; }
	const std::vector<PointLight*>& Points() const { return m_point; }
	const std::vector<SpotLight*>& Spots() const { return m_spot; }
	const Vector3& Eye() const { return m_eye; }
	RenderSettings* renderSettings() const { return m_settings.get(); }
	void setRenderSettings(RenderSettings* settings)
	{
		m_settings = settings ? SharedPtr<RenderSettings>(settings) : makeShared<RenderSettings>();
	}
	const std::array<Color, 3>& environmentColors() const { return m_environment; }
	const FogUniforms& fog() const { return m_fog; }
	const float* gpuLight(int layer = -1) const;
	const ShadowAtlas& shadows() const { return m_shadows; }
	bool picking() const { return !m_pickIds.empty(); }
	float pickId(Node* node) const { return float(m_pickIds.at(node)); }
	void setFrustum(const Matrix& vp);
	bool sees(const AABB& box) const;
	bool includes(const Node* node) const { return node && (m_cullingMask & (1u << node->layer())); }

private:
	friend class Viewport;
	std::unordered_map<Node*, uint32_t> m_pickIds;
	friend class DirectionalLight;
	friend class PointLight;
	friend class SpotLight;
	friend class SkinnedMeshRenderer;
	void addDirectional(DirectionalLight* l);
	void removeDirectional(DirectionalLight* l);
	void addPoint(PointLight* l);
	void removePoint(PointLight* l);
	void addSpot(SpotLight* l);
	void removeSpot(SpotLight* l);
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
	ShadowAtlas m_shadows;
	std::vector<DirectionalLight*> m_dir;
	std::vector<PointLight*> m_point;
	std::vector<SpotLight*> m_spot;
	std::vector<Component*> m_renderPreparation;
	std::vector<SkinnedMeshRenderer*> m_skinned;
	Vector3 m_eye{ 0.f, 0.f, 0.f };
	SharedPtr<RenderSettings> m_settings = makeShared<RenderSettings>();
	FogUniforms m_fog{};
	std::array<Color, 3> m_environment{};
	mutable float m_gpuLight[33][4 + 8 * MaxDirectionalLights]{};
	mutable uint64_t m_lightLayers = 0;
	vec4 m_frustum[6]{};
	uint32_t m_cullingMask = ~0u;
	bool m_sorted = false;
};
