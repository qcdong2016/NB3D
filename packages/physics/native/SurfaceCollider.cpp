#include "MeshCollider.h"
#include "TerrainCollider.h"
#include "StaticMeshRenderer.h"
#include "Terrain.h"
#include <Jolt/Physics/Collision/Shape/HeightFieldShape.h>
#include <Jolt/Physics/Collision/Shape/MeshShape.h>
#include <Jolt/Physics/Collision/Shape/StaticCompoundShape.h>
#include <algorithm>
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

JPH::RefConst<JPH::Shape> cookPatch(const Terrain& terrain, const Matrix& basis, int x0, int z0)
{
	const int size = terrain.patchSize();
	const float spacing = terrain.spacing();
	// Jolt splits cells along the same diagonal as the renderer. Include both shared edges.
	if (basis._11 > 0 && basis._22 > 0 && basis._33 > 0 &&
		basis._12 == 0 && basis._13 == 0 && basis._21 == 0 &&
		basis._23 == 0 && basis._31 == 0 && basis._32 == 0)
	{
		const auto origin = basis.transformPoint({x0 * spacing, 0, z0 * spacing});
		JPH::HeightFieldShapeSettings settings;
		settings.mOffset = JPH::Vec3(origin.x, origin.y, origin.z);
		settings.mScale = JPH::Vec3(spacing * basis._11, basis._22, spacing * basis._33);
		settings.mSampleCount = size + 1;
		settings.mBlockSize = 4;
		settings.mBitsPerSample = 16;
		const auto samples = terrain.getHeightSamples();
		const int stride = terrain.cellsX() + 1, width = size + 1;
		settings.mHeightSamples.resize(width * width);
		for (int row = 0; row < width; ++row)
			std::copy_n(samples.data() + (z0 + row) * stride + x0, width,
				settings.mHeightSamples.data() + row * width);
		auto result = settings.Create();
		if (result.IsValid()) return result.Get();
	}

	// Bake rotations, reflections and shear into vertices as before.
	Triangles triangles(basis);
	for (int z = z0; z <= z0 + size; ++z)
		for (int x = x0; x <= x0 + size; ++x)
			triangles.vertex({x * spacing, terrain.height(x, z), z * spacing});
	for (int z = 0; z < size; ++z)
		for (int x = 0; x < size; ++x)
		{
			const int a = z * (size + 1) + x, b = a + size + 1;
			triangles.face(a, b, b + 1);
			triangles.face(a, b + 1, a + 1);
		}
	return triangles.build();
}

using ShapeRef = JPH::RefConst<JPH::Shape>;

ShapeRef cookPlacements(const Terrain& terrain, int patch, const Matrix& basis, const std::vector<ShapeRef>& shapes)
{
	const auto& placements = terrain.getPlacements(patch);
	JPH::StaticCompoundShapeSettings compound;
	for (size_t i = 0; i < placements.size(); ++i)
	{
		const auto slot = size_t(placements[i].slot);
		if (slot >= shapes.size()) continue;
		const auto& shape = shapes[slot];
		if (!shape) continue;
		const Matrix local = basis * terrain.getPlacementTransform(patch, i, 0);
		JPH::Float4 columns[4];
		std::memcpy(columns, local.v, sizeof(columns));
		JPH::Vec3 scale;
		const auto transform = JPH::Mat44::sLoadFloat4x4(columns).Decompose(scale);
		auto scaled = shape->ScaleShape(scale);
		if (scaled.IsValid())
			compound.AddShape(transform.GetTranslation(), transform.GetQuaternion().Normalized(), scaled.Get().GetPtr());
	}
	if (compound.mSubShapes.empty()) return {};
	auto result = compound.Create();
	return result.IsValid() ? ShapeRef(result.Get()) : nullptr;
}
}

bool SurfaceCollider::matchesCookedSource(const Matrix& basis) const
{
	return m_shape && getNode() && m_source.get() && source() == m_source.get() &&
		revision() == m_revision && std::memcmp(basis.v, m_basis.v, sizeof(basis.v)) == 0;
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

Mesh* MeshCollider::getSourceMesh() const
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
	return terrain ? terrain->getCollisionRevision() : 0;
}

SurfaceCollider::Shape TerrainCollider::cook(const Matrix& basis, bool reset)
{
	const auto* terrain = getNode()->getComponent<Terrain>();
	if (reset || !terrain) m_patches.clear();
	if (!terrain) return {};
	m_patches.resize(terrain->patchCount());
	if (m_patches.empty()) return {};
	// Look up live shapes without retaining scenes or another copy of the height map.
	// Physics synchronization runs on the scene thread. Never reuse a pending edit.
	static thread_local std::vector<WeakPtr<TerrainCollider>> colliders;
	std::erase_if(colliders, [](const auto& entry) { return entry.expired(); });
	if (std::ranges::none_of(colliders, [this](const auto& entry) { return entry.get() == this; }))
		colliders.emplace_back(this);
	for (const auto& entry : colliders)
	{
		auto* other = entry.get();
		if (other == this || !other->matchesCookedSource(basis)) continue;
		const auto* tile = static_cast<const Terrain*>(other->source());
		if (tile->cellsX() != terrain->cellsX() || tile->cellsZ() != terrain->cellsZ() ||
			tile->patchSize() != terrain->patchSize() || tile->spacing() != terrain->spacing()) continue;
		const auto samples = terrain->getHeightSamples();
		if (std::memcmp(samples.data(), tile->getHeightSamples().data(), samples.size_bytes()) != 0) continue;
		bool same = terrain->getPrototypes() == tile->getPrototypes();
		for (size_t i = 0; same && i < m_patches.size(); ++i)
			same = terrain->getPlacements(i) == tile->getPlacements(i);
		if (!same) continue;
		m_patches = other->m_patches;
		for (size_t i = 0; i < m_patches.size(); ++i)
		{
			m_patches[i].revision = terrain->patchRevision(i);
			m_patches[i].placementRevision = terrain->getPlacementRevision(i);
		}
		return other->createShape();
	}

	// Root colliders on scattered prefabs become solid subshapes of the terrain body.
	// Keep their hierarchy separate from height fields to conserve Jolt subshape ID bits.
	std::vector<Shape> shapes;
	for (const auto& prefab : terrain->getPrototypes())
	{
		JPH::StaticCompoundShapeSettings parts;
		for (int i = 0; prefab && i < prefab->componentCount(); ++i)
		{
			auto* collider = dynamic_cast<Collider*>(prefab->component(i));
			if (!collider || collider->isTrigger() || collider->getStaticOnly()) continue;
			if (auto shape = collider->createShape())
				parts.AddShape(JPH::Vec3::sZero(), JPH::Quat::sIdentity(), shape.GetPtr());
		}
		shapes.emplace_back();
		if (parts.mSubShapes.empty()) continue;
		auto result = parts.Create();
		if (result.IsValid()) shapes.back() = result.Get();
	}

	const int size = terrain->patchSize(), columns = terrain->cellsX() / size;
	JPH::StaticCompoundShapeSettings compound;
	for (int index = 0; index < terrain->patchCount(); ++index)
	{
		auto& patch = m_patches[index];
		const bool heightChanged = !patch.shape || patch.revision != terrain->patchRevision(index);
		if (heightChanged)
		{
			const int x0 = index % columns * size, z0 = index / columns * size;
			patch.shape = cookPatch(*terrain, basis, x0, z0);
			patch.revision = terrain->patchRevision(index);
		}
		if (heightChanged || patch.placementRevision != terrain->getPlacementRevision(index))
		{
			patch.placements = cookPlacements(*terrain, index, basis, shapes);
			patch.placementRevision = terrain->getPlacementRevision(index);
		}
		if (patch.placements)
			compound.AddShape(JPH::Vec3::sZero(), JPH::Quat::sIdentity(), patch.placements.GetPtr());
		if (!patch.shape) return {};
		compound.AddShape(JPH::Vec3::sZero(), JPH::Quat::sIdentity(), patch.shape.GetPtr());
	}
	if (compound.mSubShapes.size() == 1) return m_patches.front().shape;
	auto result = compound.Create();
	return result.IsValid() ? Shape(result.Get()) : nullptr;
}
