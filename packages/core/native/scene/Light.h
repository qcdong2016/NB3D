#pragma once
#include "Component.h"
#include "Light.generated.h"

VibeClass({ Group: "Lighting" })
class DirectionalLight : public Component
{
	GENERATED_BODY()
public:
	VibeProperty()
	Color color{1.f, 1.f, 1.f};
	VibeProperty()
	float illuminance = 0.7f;
	Vector3 direction() const;

protected:
	void onSceneSet(Scene* scene) override;
};

VibeClass({ Group: "Lighting" })
class PointLight : public Drawable
{
	GENERATED_BODY()
public:
	VibeProperty()
	Color color{1.f, 1.f, 1.f};
	VibeProperty()
	float intensity = 1.f;
	VibeProperty({ GetCall: "self->range", SetCall: "self->setRange((float)a0)" })
	float range = 20.f;
	VibeProperty()
	float radius = 0.f;
	Vector3 position() const;
	void setRange(float r);
	AABB localBounds() const override;

protected:
	void onSceneSet(Scene* scene) override;
};

VibeClass({ Group: "Lighting" })
class SpotLight : public Drawable
{
	GENERATED_BODY()
public:
	VibeProperty()
	Color color{1.f, 1.f, 1.f};
	VibeProperty()
	float intensity = 1.f;
	VibeProperty({ GetCall: "self->range", SetCall: "self->setRange((float)a0)" })
	float range = 20.f;
	VibeProperty()
	float radius = 0.f;
	VibeProperty()
	float innerAngle = 0.f;
	VibeProperty({ GetCall: "self->outerAngle", SetCall: "self->setOuterAngle((float)a0)" })
	float outerAngle = 0.78539816f;
	Vector3 position() const;
	Vector3 direction() const;
	void setRange(float r);
	void setOuterAngle(float a);
	AABB localBounds() const override;

protected:
	void onSceneSet(Scene* scene) override;
};

VibeClass({ Group: "Lighting" })
class AmbientLight : public Component
{
	GENERATED_BODY()
public:
	VibeProperty()
	Color color{1.f, 1.f, 1.f};
	VibeProperty()
	float brightness = 0.3f;

protected:
	void onSceneSet(Scene* scene) override;
};

void writeGpuLight(const Scene* scene, float* dst);
void writeObjectLights(Scene* scene, const AABB& box, float* dst);
