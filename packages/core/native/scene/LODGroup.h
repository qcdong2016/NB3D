#pragma once
#include "StaticMeshRenderer.h"
#include "LODGroup.generated.h"

// One drawable and one set of material slots across all levels. The inherited
// mesh is LOD0 and remains the serialized reference regardless of the camera.
VibeClass()
class LODGroup : public StaticMeshRenderer
{
	GENERATED_BODY()
public:
	VibeProperty({ Name: "lod1", Type: "Mesh*", Get: "lod1", Set: "setLod1", Optional: true });
	VibeProperty({ Name: "lod2", Type: "Mesh*", Get: "lod2", Set: "setLod2", Optional: true });
	Mesh* lod1() const { return m_lod1.get(); }
	Mesh* lod2() const { return m_lod2.get(); }
	void setLod1(Mesh* mesh) { m_lod1 = mesh; markMoved(); }
	void setLod2(Mesh* mesh) { m_lod2 = mesh; markMoved(); }
	VibeProperty({ Range: [0, 1], Step: 0.01 })
	float lod0Height = 0.25f;
	VibeProperty({ Range: [0, 1], Step: 0.01 })
	float lod1Height = 0.06f;
	VibeProperty({ Range: [0, 1], Step: 0.001 })
	float cullHeight = 0.f;

	VibeFunction()
	int currentLOD() const { return m_level; }
	AABB localBounds() const override;
	Mesh* renderMesh() const override;
	bool selectLOD(const Vector3& eye, float projectionScale);

private:
	SharedPtr<Mesh> m_lod1, m_lod2;
	int m_level = 0;
};
