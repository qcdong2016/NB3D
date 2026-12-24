#pragma once
#include "Material.h"
#include "MeshShader.h"
#include <array>
#include "Texture2D.h"
#include "StandardMaterial.generated.h"

NB3DClass()
class StandardMaterial : public Material
{
	GENERATED_BODY()
public:
	NB3DProperty({ EditAnywhere: true })
	SharedPtr<MeshShader> shader;
	NB3DFunction()
	void setShader(MeshShader* value = nullptr) { shader = value; }
	NB3DFunction()
	MeshShader* getShader() const { return shader.get(); }
	std::array<SharedPtr<Texture2D>, 4> textures;
	NB3DFunction()
	void setParameterTexture(int index, Texture2D* texture = nullptr)
	{
		if (index >= 0 && index < static_cast<int>(textures.size())) textures[index] = texture;
	}
	std::array<float, 16> parameters{};
	NB3DFunction()
	float getParameter(int index) const
	{
		return index >= 0 && index < static_cast<int>(parameters.size()) ? parameters[index] : 0.f;
	}
	NB3DFunction()
	void setParameter(int index, float value)
	{
		if (index >= 0 && index < static_cast<int>(parameters.size())) parameters[index] = value;
	}

	NB3DProperty({ EditAnywhere: true, AlphaWhen: "alphaMode=Blend" })
	Color baseColor{ 1.f, 1.f, 1.f, 1.f };
	NB3DProperty({ EditAnywhere: true })
	SharedPtr<Texture2D> baseColorTexture;
	NB3DFunction()
	void setBaseColorTexture(Texture2D* texture = nullptr) { baseColorTexture = texture; }
	NB3DFunction()
	Texture2D* getBaseColorTexture() const { return baseColorTexture.get(); }
	NB3DFunction()
	void setDoubleSided(bool value) { doubleSided = value; }
	NB3DProperty({ EditAnywhere: true })
	AlphaMode alphaMode = AlphaMode::Opaque;
	NB3DProperty({ EditAnywhere: true, EditCondition: "alphaMode=Mask", Range: [0, 1], Step: 0.01 })
	float alphaCutoff = 0.5f;
};
