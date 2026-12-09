#pragma once
#include "Material.h"
#include "Texture2D.h"
#include "StandardMaterial.generated.h"

VibeClass()
class StandardMaterial : public Material
{
	GENERATED_BODY()
public:
	VibeProperty()
	Color baseColor{ 1.f, 1.f, 1.f, 1.f };
	VibeProperty()
	SharedPtr<Texture2D> baseColorTexture;
	VibeFunction()
	void setBaseColorTexture(Texture2D* texture = nullptr) { baseColorTexture = texture; }
	VibeFunction()
	Texture2D* getBaseColorTexture() const { return baseColorTexture.get(); }
	VibeFunction()
	void setDoubleSided(bool value) { doubleSided = value; }
	VibeProperty()
	AlphaMode alphaMode = AlphaMode::Opaque;
	VibeProperty()
	float alphaCutoff = 0.5f;
};
