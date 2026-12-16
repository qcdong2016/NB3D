#pragma once
#include "Component.h"
#include "Material.h"
#include "Mesh.h"
#include "MeshRenderer.generated.h"

VibeClass()
class MeshRenderer : public Drawable
{
	GENERATED_BODY()
public:
	VibeProperty({ Name: "mesh", Type: "Mesh*", MetadataOnly: true, AssetReference: "mesh" });
	VibeProperty({ Name: "materials", Type: "Material*", MetadataOnly: true, AssetReference: "materials", AssetSlots: true });
	void refreshRenderPasses();

protected:
	void assignMesh(Mesh* mesh);
	void assignMaterial(int slot, Material* material);
	Material* assignedMaterial(int slot) const;
	const Material& effectiveMaterial(int slot, const Material& fallback) const;
	virtual RenderPassKind renderPass(const Material* material) const;
	SharedPtr<Mesh> m_mesh;
	std::vector<SharedPtr<Material>> m_materials;
};
