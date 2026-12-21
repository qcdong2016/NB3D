#pragma once
#include "Component.h"
#include "Material.h"
#include "Mesh.h"
#include "MeshRenderer.generated.h"

NB3DClass({ EditorHidden: true })
class MeshRenderer : public Drawable
{
	GENERATED_BODY()
public:
	NB3DProperty({ Name: "mesh", Type: "Mesh*", Get: "GetMesh", Set: "setMesh", Optional: true });
	NB3DProperty({ Name: "materials", Type: "std::vector<Material*>", Get: "getMaterials", Set: "setMaterials" });
	Mesh* GetMesh() const { return m_mesh.get(); }
	NB3DFunction()
	virtual void setMesh(Mesh* mesh = nullptr) { assignMesh(mesh); }
	NB3DFunction()
	void setMaterial(int slot, Material* material = nullptr);
	NB3DFunction()
	Material* material(int slot) const;
	NB3DFunction()
	void clearMaterials();
	virtual std::vector<Material*> getMaterials() const;
	void setMaterials(const std::vector<Material*>& materials);
	virtual Mesh* renderMesh() const { return GetMesh(); }
	virtual Mesh* transitionMesh() const { return nullptr; }
	void refreshRenderPasses();

protected:
	void assignMesh(Mesh* mesh);
	const Material& effectiveMaterial(int slot, const Material& fallback) const;
	virtual RenderPassKind renderPass(const Material* material) const;
	SharedPtr<Mesh> m_mesh;
	std::vector<SharedPtr<Material>> m_materials;
};
