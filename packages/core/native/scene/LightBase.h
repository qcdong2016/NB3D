#pragma once
#include "Component.h"
#include "LightBase.generated.h"

NB3DEnum()
enum class LightShadows : uint8_t
{
	None,
	Hard,
	Soft,
};

NB3DClass({ EditorHidden: true, Constructible: false })
class Light : public Drawable
{
	GENERATED_BODY()
public:
	NB3DProperty()
	Color color{1.f, 1.f, 1.f};
	NB3DProperty({ EditAnywhere: false })
	int cullingMask = 0x7fffffff;
	bool affects(int layer) const { return (uint32_t(cullingMask) & (1u << layer)) != 0; }
	NB3DProperty({ Name: "shadows", Type: "LightShadows", Get: "getShadows", GetCall: "static_cast<int>(self->getShadows())", Set: "setShadows" });
	LightShadows getShadows() const { return m_shadows; }
	void setShadows(LightShadows value) { m_shadows = value; }
	NB3DProperty({ Range: "0,1" })
	float shadowStrength = 1.f;
	NB3DProperty({ Range: "0,4" })
	float shadowBias = 0.5f;
	NB3DProperty({ Range: "0,4" })
	float shadowNormalBias = 1.f;
	NB3DProperty()
	float shadowNearPlane = 0.05f;

private:
	LightShadows m_shadows = LightShadows::None;
};
