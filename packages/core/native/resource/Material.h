#pragma once
#include "GpuObjects.h"
#include "RenderPass.h"
#include "math_types.hpp"
#include "Material.generated.h"

VibeEnum()
enum class MaterialKind : uint8_t
{
	Lit,
	Water,
	Debug,
	Layered,
	Particle,
};

VibeEnum()
enum class AlphaMode : uint8_t
{
	Opaque,
	Mask,
	Blend,
};

VibeClass()
class Material : public Resource
{
	GENERATED_BODY()
public:
	Material() : Resource({}) {}
	bool load(const std::string&) override { return false; }
	VibeProperty()
	SharedPtr<Texture2D> map;
	VibeProperty()
	SharedPtr<Texture2D> map2;
	SharedPtr<GpuSampler> sampler;
	VibeProperty()
	RenderPassKind pass = RenderPassKind::Opaque;
	VibeProperty()
	MaterialKind kind = MaterialKind::Lit;
	VibeProperty({ EditAnywhere: true })
	bool doubleSided = false;
	bool depthTest = true;
	bool depthWrite = true;
	bool transparent = false;
	bool wireframe = false;
	VibeProperty()
	float alphaRef = 221.f / 255.f;
	VibeProperty()
	Color color{ 1.f, 1.f, 1.f, 1.f };
};
