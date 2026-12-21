#pragma once
#include "Component.h"
#include "Resource.h"
#include "Gizmos.h"
#include <memory>
#include <vector>
#include "Navigation.generated.h"

class NavMeshSurface;

VibeClass()
class NavMeshPath : public RefCounted
{
	GENERATED_BODY()
public:
	VibeFunction()
	int getCornerCount() const { return int(m_corners.size()); }
	VibeFunction()
	Vector3 getCorner(int index) const { return index >= 0 && index < getCornerCount() ? m_corners[index] : Vector3{}; }

private:
	friend class NavMeshData;
	std::vector<Vector3> m_corners;
};

VibeClass()
class NavMeshData : public Resource
{
	GENERATED_BODY()
public:
	NavMeshData();
	~NavMeshData() override;
	VibeFunction()
	bool load(const std::string& path) override;
	VibeFunction()
	bool save(const std::string& path);
	VibeFunction()
	int getPolygonCount() const;
	VibeFunction()
	int getTileCount() const;
	VibeFunction()
	void draw(Gizmos* gizmos) const;
	VibeFunction()
	SharedPtr<NavMeshPath> calculatePath(Vector3 start, Vector3 end) const;
	bool bake(const NavMeshSurface& surface);

private:
	struct Impl;
	std::unique_ptr<Impl> m_impl;
};

VibeClass({ Group: "Navigation" })
class NavMeshSurface : public Component
{
	GENERATED_BODY()
public:
	VibeProperty({ Range: [0.05, 5], Step: 0.05 })
	float agentRadius = 0.4f;
	VibeProperty({ Range: [0.3, 10], Step: 0.1 })
	float agentHeight = 1.8f;
	VibeProperty({ Range: [0, 2], Step: 0.05 })
	float agentClimb = 0.3f;
	VibeProperty({ Range: [0, 89], Step: 1 })
	float agentSlope = 45.f;
	VibeProperty({ Range: [0.05, 1], Step: 0.05 })
	float voxelSize = 0.1f;
	VibeProperty({})
	bool tiled = false;
	VibeProperty({ Range: [16, 512], Step: 1 })
	int tileSize = 64;
	VibeProperty({ Name: "navMeshData", Type: "NavMeshData*", Get: "getNavMeshData", Set: "setNavMeshData", Optional: true });
	NavMeshData* getNavMeshData() const { return m_data.get(); }
	void setNavMeshData(NavMeshData* data) { m_data.reset(data); }
	VibeFunction()
	SharedPtr<NavMeshData> buildNavMesh();

private:
	SharedPtr<NavMeshData> m_data;
};

VibeClass({ Group: "Navigation" })
class NavMeshAgent : public Component
{
	GENERATED_BODY()
public:
	VibeProperty({ Range: [0, 100], Step: 0.1 })
	float speed = 3.5f;
	VibeProperty({ Range: [0, 10], Step: 0.05 })
	float stoppingDistance = 0.1f;
	VibeProperty({})
	bool isStopped = false;
	VibeProperty({ Name: "hasPath", Type: "bool", Get: "getHasPath", EditAnywhere: false });
	bool getHasPath() const { return m_path && m_next < m_path->getCornerCount(); }
	VibeProperty({ Name: "remainingDistance", Type: "float", Get: "getRemainingDistance", EditAnywhere: false });
	float getRemainingDistance() const;
	VibeFunction()
	bool setDestination(Vector3 target);
	VibeFunction()
	void resetPath();
	VibeFunction()
	static void step(Node* root, float deltaTime);
	VibeFunction()
	void drawPath(Gizmos* gizmos) const;
private:
	void onSceneSet(Scene* scene) override;
	void advance(float dt);
	bool m_driving = false;
	SharedPtr<NavMeshPath> m_path;
	int m_next = 0;
};
