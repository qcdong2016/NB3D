#pragma once
#include "Environment.h"
#include "Light.h"
#include "Node.h"
#include "RenderPass.h"
#include <vector>

class DirectionalLight;
class PointLight;
class SpotLight;
class Bvh;
class Drawable;
class SkinnedMeshRenderer;

struct RenderWorld
{
	Bvh* tree = nullptr;
	std::vector<DirectionalLight*> directionals;
	std::vector<PointLight*> points;
	std::vector<SpotLight*> spots;
	std::vector<Component*> preparation;
	std::vector<ReflectionProbe*> probes;
	std::vector<SkinnedMeshRenderer*> skinned;
};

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
	Bvh* tree() const { return m_world.tree; }
	void noteMoved(Node* n);
	void updateRenderComponents(double seconds);
	void addRenderPreparation(Component* component);
	void removeRenderPreparation(Component* component);
	const std::vector<DirectionalLight*>& Directionals() const { return m_world.directionals; }
	const std::vector<PointLight*>& Points() const { return m_world.points; }
	const std::vector<SpotLight*>& Spots() const { return m_world.spots; }
	RenderSettings* renderSettings() const { return m_settings.get(); }
	void setRenderSettings(RenderSettings* settings)
	{
		m_settings = settings ? SharedPtr<RenderSettings>(settings) : makeShared<RenderSettings>();
	}
	const RenderWorld& world() const { return m_world; }

private:
	friend class ReflectionProbe;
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
	RenderWorld m_world;
	SharedPtr<RenderSettings> m_settings = makeShared<RenderSettings>();
};
