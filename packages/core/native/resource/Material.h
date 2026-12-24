#pragma once
#include "GpuObjects.h"
#include "RenderPass.h"
#include "math_types.hpp"
#include "Material.generated.h"

NB3DEnum()
enum class MaterialKind : uint8_t
{
	Lit,
	Water,
	Debug,
	Layered,
	Particle,
	Skybox,
	PostProcess,
	SSAO,
	ShadowClear,
	EnvironmentFilter,
	ScreenEffects,
};

NB3DEnum()
enum class AlphaMode : uint8_t
{
	Opaque,
	Mask,
	Blend,
};

NB3DClass()
class Material : public Resource
{
	GENERATED_BODY()
public:
	Material() : Resource({}) {}
	bool load(const std::string&) override { return false; }
	NB3DProperty()
	SharedPtr<Texture2D> map;
	NB3DProperty()
	SharedPtr<Texture2D> map2;
	SharedPtr<GpuSampler> sampler;
	NB3DProperty()
	RenderPassKind pass = RenderPassKind::Opaque;
	NB3DProperty()
	MaterialKind kind = MaterialKind::Lit;
	NB3DProperty({ EditAnywhere: true })
	bool doubleSided = false;
	bool depthTest = true;
	bool depthWrite = true;
	bool transparent = false;
	bool wireframe = false;
	NB3DProperty()
	float alphaRef = 221.f / 255.f;
	NB3DProperty()
	Color color{ 1.f, 1.f, 1.f, 1.f };
};
