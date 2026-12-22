#pragma once
#include "SurfaceCollider.h"
#include "TerrainCollider.generated.h"

NB3DClass({ Group: "Physics" })
class TerrainCollider : public SurfaceCollider
{
	GENERATED_BODY()
private:
	RefCounted* source() const override;
	uint64_t revision() const override;
	Shape cook(const Matrix& basis, bool reset) override;
	struct Patch
	{
		uint64_t revision{}, placementRevision{};
		Shape shape, placements;
	};
	std::vector<Patch> m_patches;
};
