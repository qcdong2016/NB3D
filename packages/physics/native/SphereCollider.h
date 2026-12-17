#pragma once
#include "Physics.h"
#include "SphereCollider.generated.h"

VibeClass({ Group: "Physics" })
class SphereCollider : public Collider
{
	GENERATED_BODY()
public:
	VibeProperty({ Range: [0.001, 1000], Step: 0.1 })
	float radius = 0.5f;
	VibeFunction()
	void refreshShape();
protected:
	JPH::RefConst<JPH::Shape> createShape() const override;
};
