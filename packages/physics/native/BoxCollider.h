#pragma once
#include "Physics.h"
#include "BoxCollider.generated.h"

NB3DClass({ Group: "Physics" })
class BoxCollider : public Collider
{
	GENERATED_BODY()
public:
	NB3DProperty({ Range: [0.001, 1000], Step: 0.1 })
	Vector3 size{1.f, 1.f, 1.f};
	NB3DFunction()
	void refreshShape();
protected:
	JPH::RefConst<JPH::Shape> createShape() const override;
};
