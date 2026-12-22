#include "MeshCollider.h"
#include "TerrainCollider.h"
#include "StaticMeshRenderer.h"
#include "Terrain.h"
#include <Jolt/Physics/Collision/Shape/MeshShape.h>
#include <Jolt/Physics/Collision/Shape/StaticCompoundShape.h>
#include <cstring>

namespace {
class Triangles
{
public:
	explicit Triangles(Matrix basis) : m_basis(basis), m_flip(glm_mat4_det(basis.v) < 0.f) {}

	void vertex(const Vector3& point)
	{
		const auto p = m_basis.transformPoint(point);
		m_vertices.emplace_back(p.x, p.y, p.z);
	}

	void face(uint32_t a, uint32_t b, uint32_t c)
	{
		if (a >= m_vertices.size() || b >= m_vertices.size() || c >= m_vertices.size()) return;
		if (m_flip) std::swap(b, c);
		m_faces.emplace_back(a, b, c, 0);
	}

	JPH::RefConst<JPH::Shape> build()
	{
		if (m_faces.empty()) return {};
		JPH::MeshShapeSettings settings(std::move(m_vertices), std::move(m_faces));
		auto result = settings.Create();
		return result.IsValid() ? JPH::RefConst<JPH::Shape>(result.Get()) : nullptr;
	}
private:
	Matrix m_basis;
	bool m_flip;
	JPH::VertexList m_vertices;
	JPH::IndexedTriangleList m_faces;
};
}

bool SurfaceCollider::synchronize()
{
	auto* data = source();
	auto basis = getNode()->worldMatrix();
	basis._41 = basis._42 = basis._43 = 0;
	basis = basis * Matrix::translate(center);
	const bool reset = data != m_source.get() || std::memcmp(basis.v, m_basis.v, sizeof(basis.v)) != 0;
	const auto version = revision();
	if (!reset && version == m_revision && (data || !m_shape)) return false;
	m_source.reset(data);
	m_revision = version;
	m_basis = basis;
	m_shape = cook(basis, reset);
	return true;
}

Mesh* MeshCollider::source() const
{
	if (m_mesh) return m_mesh.get();
	auto* renderer = getNode()->getComponent<StaticMeshRenderer>();
	return renderer ? renderer->GetMesh() : nullptr;
}

SurfaceCollider::Shape MeshCollider::cook(const Matrix& basis, bool)
{
	const auto* mesh = source();
	if (!mesh || mesh->skinned()) return {};
	Triangles triangles(basis);
	for (const auto& vertex : mesh->positions()) triangles.vertex(vertex);
	const auto& indices = mesh->indices();
	for (const auto& part : mesh->subMeshes)
	{
		if (size_t(part.first) + part.count > indices.size()) continue;
		for (size_t i = part.first; i + 2 < size_t(part.first) + part.count; i += 3)
			triangles.face(indices[i], indices[i + 1], indices[i + 2]);
	}
	return triangles.build();
}

RefCounted* TerrainCollider::source() const
{
	return getNode()->getComponent<Terrain>();
}

uint64_t TerrainCollider::revision() const
{
	const auto* terrain = getNode()->getComponent<Terrain>();
	return terrain ? terrain->heightRevision() : 0;
}

SurfaceCollider::Shape TerrainCollider::cook(const Matrix& basis, bool reset)
{
	const auto* terrain = getNode()->getComponent<Terrain>();
	if (reset || !terrain) m_patches.clear();
	if (!terrain) return {};
	m_patches.resize(terrain->patchCount());
	if (m_patches.empty()) return {};
	const int size = terrain->patchSize(), columns = terrain->cellsX() / size;
	const float spacing = terrain->spacing();
	JPH::StaticCompoundShapeSettings compound;
	for (int index = 0; index < terrain->patchCount(); ++index)
	{
		auto& patch = m_patches[index];
		if (patch.revision != terrain->patchRevision(index))
		{
			// Use the same diagonal and shared border samples as full-resolution rendering.
			Triangles triangles(basis);
			const int x0 = index % columns * size, z0 = index / columns * size;
			for (int z = z0; z <= z0 + size; ++z)
				for (int x = x0; x <= x0 + size; ++x)
					triangles.vertex({x * spacing, terrain->height(x, z), z * spacing});
			for (int z = 0; z < size; ++z)
				for (int x = 0; x < size; ++x)
				{
					const int a = z * (size + 1) + x, b = a + size + 1;
					triangles.face(a, b, b + 1);
					triangles.face(a, b + 1, a + 1);
				}
			patch.shape = triangles.build();
			patch.revision = terrain->patchRevision(index);
		}
		if (!patch.shape) return {};
		compound.AddShape(JPH::Vec3::sZero(), JPH::Quat::sIdentity(), patch.shape.GetPtr());
	}
	if (m_patches.size() == 1) return m_patches.front().shape;
	auto result = compound.Create();
	return result.IsValid() ? Shape(result.Get()) : nullptr;
}
