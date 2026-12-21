#pragma once
#include "Physics.h"
#include "SphereCollider.generated.h"

NB3DClass({ Group: "Physics" })
class SphereCollider : public Collider
{
	GENERATED_BODY()
public:
	NB3DProperty({ Range: [0.001, 1000], Step: 0.1 })
	float radius = 0.5f;
	NB3DFunction()
	void refreshShape();
protected:
	JPH::RefConst<JPH::Shape> createShape() const override;
};
