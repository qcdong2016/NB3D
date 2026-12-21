#pragma once
#include "Physics.h"
#include "BoxCollider.generated.h"

NB3DClass({ Group: "Physics" })
class BoxCollider : public Collider
{
	GENERATED_BODY()
public:
	NB3DFunction()
	void refreshShape();
protected:
	JPH::RefConst<JPH::Shape> createShape() const override;
};
