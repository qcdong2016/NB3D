#pragma once
#include "Physics.h"
#include "CapsuleCollider.generated.h"

VibeClass({ Group: "Physics" })
class CapsuleCollider : public Collider
{
	GENERATED_BODY()
public:
	VibeProperty({ Range: [0.001, 1000], Step: 0.1 })
	float radius = 0.5f;
	VibeProperty({ Range: [0.001, 1000], Step: 0.1 })
	float height = 2.f;
	VibeFunction()
	void refreshShape();
protected:
	JPH::RefConst<JPH::Shape> createShape() const override;
};
