#pragma once
#include "Component.h"
#include "Resource.h"
#include "Gizmos.h"
#include <memory>
#include <vector>
#include "Navigation.generated.h"

class NavMeshSurface;

NB3DEnum()
enum class NavMeshCollectGeometry : uint8_t
{
	RenderMeshes,
	PhysicsColliders,
};

NB3DEnum()
enum class CollectObjects : uint8_t
{
	All = 0,
	Children = 2,
};

NB3DClass()
class NavMeshPath : public RefCounted
{
	GENERATED_BODY()
public:
	NB3DFunction()
	int getCornerCount() const { return int(m_corners.size()); }
	NB3DFunction()
	Vector3 getCorner(int index) const { return index >= 0 && index < getCornerCount() ? m_corners[index] : Vector3{}; }

private:
	friend class NavMeshData;
	std::vector<Vector3> m_corners;
};

NB3DClass()
class NavMeshData : public Resource
{
	GENERATED_BODY()
public:
	NavMeshData();
	~NavMeshData() override;
	NB3DFunction()
	bool load(const std::string& path) override;
	NB3DFunction()
	bool save(const std::string& path);
	NB3DFunction()
	int getPolygonCount() const;
	NB3DFunction()
	int getTileCount() const;
	NB3DFunction()
	void draw(Gizmos* gizmos) const;
	NB3DFunction()
	SharedPtr<NavMeshPath> calculatePath(Vector3 start, Vector3 end) const;
	bool bake(const NavMeshSurface& surface);

private:
	struct Impl;
	std::unique_ptr<Impl> m_impl;
};

NB3DClass({ Group: "Navigation" })
class NavMeshSurface : public Component
{
	GENERATED_BODY()
public:
	NB3DProperty({ Name: "collectObjects", Type: "CollectObjects", Get: "getCollectObjects", GetCall: "static_cast<int>(self->getCollectObjects())", Set: "setCollectObjects" });
	CollectObjects getCollectObjects() const { return m_collectObjects; }
	void setCollectObjects(CollectObjects value) { m_collectObjects = value; }
	NB3DProperty({ Name: "useGeometry", Type: "NavMeshCollectGeometry", Get: "getUseGeometry", GetCall: "static_cast<int>(self->getUseGeometry())", Set: "setUseGeometry" });
	NavMeshCollectGeometry getUseGeometry() const { return m_useGeometry; }
	void setUseGeometry(NavMeshCollectGeometry value) { m_useGeometry = value; }
	NB3DProperty({})
	int layerMask = 0x7fffffff;
	NB3DProperty({ Range: [0.05, 5], Step: 0.05 })
	float agentRadius = 0.4f;
	NB3DProperty({ Range: [0.3, 10], Step: 0.1 })
	float agentHeight = 1.8f;
	NB3DProperty({ Range: [0, 2], Step: 0.05 })
	float agentClimb = 0.3f;
	NB3DProperty({ Range: [0, 89], Step: 1 })
	float agentSlope = 45.f;
	NB3DProperty({ Range: [0.05, 1], Step: 0.05 })
	float voxelSize = 0.1f;
	NB3DProperty({})
	bool tiled = false;
	NB3DProperty({ Range: [16, 512], Step: 1 })
	int tileSize = 64;
	NB3DProperty({ Name: "navMeshData", Type: "NavMeshData*", Get: "getNavMeshData", Set: "setNavMeshData", Optional: true });
	NavMeshData* getNavMeshData() const { return m_data.get(); }
	void setNavMeshData(NavMeshData* data) { m_data.reset(data); }
	NB3DFunction()
	SharedPtr<NavMeshData> buildNavMesh();

private:
	CollectObjects m_collectObjects = CollectObjects::All;
	NavMeshCollectGeometry m_useGeometry = NavMeshCollectGeometry::RenderMeshes;
	SharedPtr<NavMeshData> m_data;
};

NB3DClass({ Group: "Navigation" })
class NavMeshAgent : public Component
{
	GENERATED_BODY()
public:
	NB3DProperty({ Range: [0, 100], Step: 0.1 })
	float speed = 3.5f;
	NB3DProperty({ Range: [0, 10], Step: 0.05 })
	float stoppingDistance = 0.1f;
	NB3DProperty({})
	bool isStopped = false;
	NB3DProperty({ Name: "hasPath", Type: "bool", Get: "getHasPath", EditAnywhere: false });
	bool getHasPath() const { return m_path && m_next < m_path->getCornerCount(); }
	NB3DProperty({ Name: "remainingDistance", Type: "float", Get: "getRemainingDistance", EditAnywhere: false });
	float getRemainingDistance() const;
	NB3DFunction()
	bool setDestination(Vector3 target);
	NB3DFunction()
	void resetPath();
	NB3DFunction()
	static void step(Node* root, float deltaTime);
	NB3DFunction()
	void drawPath(Gizmos* gizmos) const;
private:
	void onSceneSet(Scene* scene) override;
	void advance(float dt);
	bool m_driving = false;
	SharedPtr<NavMeshPath> m_path;
	int m_next = 0;
};
