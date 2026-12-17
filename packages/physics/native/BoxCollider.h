#pragma once
#include "Physics.h"
#include "BoxCollider.generated.h"

VibeClass()
class BoxCollider : public Collider
{
	GENERATED_BODY()
public:
	VibeFunction()
	void refreshShape();
protected:
	JPH::RefConst<JPH::Shape> createShape() const override;
};
