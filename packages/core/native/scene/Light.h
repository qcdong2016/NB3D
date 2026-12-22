#pragma once
#include "LightBase.h"
#include "Light.generated.h"

NB3DClass({ Group: "Lighting" })
class DirectionalLight : public Light
{
	GENERATED_BODY()
public:
	NB3DProperty()
	float illuminance = 0.7f;
	Vector3 direction() const;

protected:
	void onSceneSet(Scene* scene) override;
};

NB3DClass({ Group: "Lighting" })
class PointLight : public Light
{
	GENERATED_BODY()
public:
	NB3DProperty()
	float intensity = 1.f;
	NB3DProperty({ GetCall: "self->range", SetCall: "self->setRange((float)a0)" })
	float range = 20.f;
	NB3DProperty()
	float radius = 0.f;
	NB3DProperty()
	bool inverseSquaredFalloff = false;
	AABB worldBounds() const override;
	Vector3 position() const;
	void setRange(float r);
	AABB localBounds() const override;

protected:
	void onSceneSet(Scene* scene) override;
};

NB3DClass({ Group: "Lighting" })
class SpotLight : public Light
{
	GENERATED_BODY()
public:
	NB3DProperty()
	float intensity = 1.f;
	NB3DProperty({ GetCall: "self->range", SetCall: "self->setRange((float)a0)" })
	float range = 20.f;
	NB3DProperty()
	float radius = 0.f;
	NB3DProperty()
	bool inverseSquaredFalloff = false;
	AABB worldBounds() const override;
	NB3DProperty()
	float innerAngle = 0.f;
	NB3DProperty({ GetCall: "self->outerAngle", SetCall: "self->setOuterAngle((float)a0)" })
	float outerAngle = 0.78539816f;
	Vector3 position() const;
	Vector3 direction() const;
	void setRange(float r);
	void setOuterAngle(float a);
	AABB localBounds() const override;

protected:
	void onSceneSet(Scene* scene) override;
};

constexpr int MaxDirectionalLights = 4;
void writeGpuLight(const Scene& scene, int layer, float* dst);
void writeObjectLights(Scene* scene, const AABB& box, int layer, float* dst);
