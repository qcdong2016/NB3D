#pragma once
#include "SurfaceCollider.h"
#include "Mesh.h"
#include "MeshCollider.generated.h"

NB3DClass({ Group: "Physics" })
class MeshCollider : public SurfaceCollider
{
	GENERATED_BODY()
public:
	// An unassigned mesh follows the static renderer's source, never its current LOD.
	NB3DProperty({ Name: "sharedMesh", Type: "Mesh*", Get: "getSharedMesh", Set: "setSharedMesh", Optional: true });
	Mesh* getSharedMesh() const { return m_mesh.get(); }
	NB3DFunction()
	void setSharedMesh(Mesh* mesh = nullptr) { m_mesh.reset(mesh); }
	Mesh* getSourceMesh() const;
private:
	Mesh* source() const override { return getSourceMesh(); }
	Shape cook(const Matrix& basis, bool reset) override;
	SharedPtr<Mesh> m_mesh;
};
