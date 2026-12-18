#pragma once
#include "Material.h"
#include <array>

// RGBA weights in Material::map, with world-space tiling for each surface.
class LayeredMaterial : public Material
{
public:
	LayeredMaterial() { kind = MaterialKind::Layered; }
	std::array<SharedPtr<Texture2D>, 4> textures;
	std::array<Vector4, 4> tintScale;
};
