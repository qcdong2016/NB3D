#include "LODGroup.h"
#include <algorithm>
#include <cmath>

AABB LODGroup::localBounds() const
{
	auto bounds = StaticMeshRenderer::localBounds();
	for (auto* mesh : {lod1(), lod2()})
		if (mesh && mesh->bounds().valid())
		{
			bounds.include(mesh->bounds().min());
			bounds.include(mesh->bounds().max());
		}
	return bounds;
}

Mesh* LODGroup::renderMesh() const
{
	if (m_level == 2 && lod2()) return lod2();
	if (m_level >= 1 && lod1()) return lod1();
	return GetMesh();
}

bool LODGroup::selectLOD(const Vector3& eye, float projectionScale)
{
	const auto bounds = worldBounds();
	const auto center = bounds.center(), low = bounds.min(), high = bounds.max();
	const float size = std::max({high.x - low.x, high.y - low.y, high.z - low.z});
	const float distance = std::hypot(center.x - eye.x, center.y - eye.y, center.z - eye.z);
	const float height = size * projectionScale / std::max(distance, 0.0001f);
	const float middle = std::clamp(lod0Height, 0.f, 1.f);
	const float far = std::clamp(lod1Height, 0.f, middle);
	if (height < std::clamp(cullHeight, 0.f, far)) m_level = -1;
	else if (height < far && lod2()) m_level = 2;
	else if (height < middle && lod1()) m_level = 1;
	else m_level = 0;
	return m_level >= 0;
}
