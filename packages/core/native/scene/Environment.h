#pragma once
#include "Component.h"
#include "Texture2D.h"
#include "Environment.generated.h"

class Camera;

NB3DEnum()
enum class FogMode : uint8_t
{
	Linear = 1,
	Exponential = 2,
	ExponentialSquared = 3,
};

struct FogUniforms
{
	Vector4 colorDensity{};
	Vector4 eyeStart{};
	Vector4 modeEndHeightFar{};
};

NB3DClass({ Group: "Lighting" })
class Skybox : public Component
{
	GENERATED_BODY()
public:
	NB3DProperty()
	Color zenith{0.19f, 0.45f, 0.8f};
	NB3DProperty()
	Color horizon{0.76f, 0.84f, 0.9f};
	NB3DProperty()
	Color ground{0.24f, 0.29f, 0.32f};
	NB3DProperty()
	float sunIntensity = 1.f;
	NB3DProperty({ Range: "0,1" })
	float cloudCover = 0.f;
	NB3DProperty()
	float rotation = 0.f;
	NB3DProperty({ Name: "panorama", Type: "Texture2D*", Get: "getPanorama", Set: "setPanorama", Optional: true });
	Texture2D* getPanorama() const { return m_panorama.get(); }
	void setPanorama(Texture2D* value) { m_panorama = value; }

	void draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Camera& camera,
		const RenderView& renderView) const;

private:
	SharedPtr<Texture2D> m_panorama;
};

// A custom, baked panorama with a box-shaped influence volume.
NB3DClass({ Group: "Lighting" })
class ReflectionProbe : public Component
{
	GENERATED_BODY()
public:
	NB3DProperty()
	Vector3 center{};
	NB3DProperty()
	Vector3 size{10, 10, 10};
	NB3DProperty()
	int importance = 0;
	NB3DProperty()
	float intensity = 1.f;
	NB3DProperty()
	SharedPtr<Texture2D> customBakedTexture;
protected:
	void onSceneSet(Scene* scene) override;
};

NB3DEnum()
enum class ShadowCascades : uint8_t
{
	One = 1,
	Two = 2,
	Four = 4,
};

NB3DEnum()
enum class ShadowResolution : uint8_t
{
	Low,
	Medium,
	High,
};

NB3DEnum()
enum class ToneMapping : uint8_t
{
	None,
	Reinhard,
	ACES,
};

NB3DClass()
class RenderSettings : public RefCounted
{
	GENERATED_BODY()
public:
	NB3DProperty()
	bool screenSpaceReflections = false;
	NB3DProperty({ Range: "0,2" })
	float reflectionStrength = 1.f;
	NB3DProperty()
	bool volumetricFog = false;
	NB3DProperty({ Range: "0,0.2", Step: 0.001 })
	float volumetricFogDensity = 0.012f;
	NB3DProperty({ Range: "0,1" })
	float fogHeightFalloff = 0.08f;
	NB3DProperty()
	bool ssao = false;
	NB3DProperty({ Range: "0.05,3", Step: 0.05 })
	float ssaoRadius = 0.6f;
	NB3DProperty({ Range: "0,4", Step: 0.05 })
	float ssaoIntensity = 1.5f;
	NB3DProperty({ Range: "0,0.3", Step: 0.005 })
	float ssaoBias = 0.035f;
	NB3DProperty({ Range: "0,1" })
	float ssaoDirectLightingStrength = 0.f;
	NB3DProperty()
	bool hdr = false;
	NB3DProperty()
	ToneMapping toneMapping = ToneMapping::ACES;
	NB3DProperty({ Range: "-8,8", Step: 0.1 })
	float exposure = 0.f;
	NB3DProperty({ Name: "colorLookup", Type: "Texture2D*", Get: "getColorLookup", Set: "setColorLookup", Optional: true });
	Texture2D* getColorLookup() const { return m_colorLookup.get(); }
	void setColorLookup(Texture2D* value) { m_colorLookup = value; }
	NB3DProperty({ Range: "0,1" })
	float colorLookupContribution = 1.f;
	NB3DProperty()
	bool bloom = false;
	NB3DProperty({ Range: "0,10", Step: 0.05 })
	float bloomThreshold = 1.f;
	NB3DProperty({ Range: "0,3", Step: 0.05 })
	float bloomIntensity = 0.35f;
	NB3DProperty({ Range: "0,1" })
	float bloomScatter = 0.7f;
	NB3DProperty()
	Color ambientLight{1.f, 1.f, 1.f};
	NB3DProperty()
	float ambientIntensity = 0.3f;
	NB3DProperty()
	float reflectionIntensity = 1.f;
	NB3DProperty()
	float shadowDistance = 100.f;
	NB3DProperty({ Range: "0.1,2" })
	float shadowLODBias = 1.f;
	NB3DProperty()
	ShadowResolution shadowResolution = ShadowResolution::Medium;
	NB3DProperty()
	ShadowCascades shadowCascades = ShadowCascades::Four;
	NB3DProperty({ Range: "0,1" })
	float shadowCascade2Split = 0.3f;
	NB3DProperty()
	Vector3 shadowCascade4Split{0.1f, 0.25f, 0.5f};
	NB3DProperty({ Range: "0,0.4" })
	float shadowCascadeBlend = 0.1f;
	NB3DProperty()
	bool fog = false;
	NB3DProperty()
	FogMode fogMode = FogMode::Exponential;
	NB3DProperty()
	Color fogColor{0.76f, 0.84f, 0.9f};
	NB3DProperty()
	float fogStartDistance = 10.f;
	NB3DProperty()
	float fogEndDistance = 300.f;
	NB3DProperty({ Step: 0.001 })
	float fogDensity = 0.005f;
	NB3DProperty()
	float skyFogHeight = 40.f;
	NB3DProperty()
	bool skyboxEnabled = false;
	NB3DFunction()
	Skybox* getSkybox() const { return m_skybox.get(); }

private:
	SharedPtr<Texture2D> m_colorLookup;
	SharedPtr<Skybox> m_skybox = makeShared<Skybox>();
};
