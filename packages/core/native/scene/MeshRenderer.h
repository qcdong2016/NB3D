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
	VibeProperty({ Name: "mesh", Type: "Mesh*", Get: "GetMesh", Set: "setMesh", Optional: true });
	VibeProperty({ Name: "materials", Type: "std::vector<Material*>", Get: "getMaterials", Set: "setMaterials" });
	Mesh* GetMesh() const { return m_mesh.get(); }
	virtual void setMesh(Mesh* mesh) { assignMesh(mesh); }
	std::vector<Material*> getMaterials() const;
	void setMaterials(const std::vector<Material*>& materials);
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
