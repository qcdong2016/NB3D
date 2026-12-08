#include "Terrain.h"
#include "MeshDrawable.h"
#include "Scene.h"
#include "Texture2D.h"
#include <algorithm>
#include <bit>
#include <cmath>

namespace {

constexpr int maxGrassPerPatch = 4096;

uint32_t mix(uint32_t value)
{
	value ^= value >> 16;
	value *= 0x7feb352dU;
	value ^= value >> 15;
	value *= 0x846ca68bU;
	return value ^ (value >> 16);
}

float unit(uint32_t value)
{
	return float(mix(value) >> 8) / 16777216.f;
}

}

bool TerrainGrass::configure(const Color& tint, float density, float minHeight, float maxHeight,
	float drawDistance, int seed, int terrainLayer)
{
	if (!std::isfinite(tint.r) || !std::isfinite(tint.g) || !std::isfinite(tint.b) ||
		!(density >= 0.f && density <= 200.f) || !(minHeight > 0.f && maxHeight >= minHeight && maxHeight <= 1000.f) ||
		!(drawDistance > 0.f && std::isfinite(drawDistance)) || terrainLayer < -1 || terrainLayer >= 4) return false;
	m_tint = {std::clamp(tint.r, 0.f, 1.f), std::clamp(tint.g, 0.f, 1.f), std::clamp(tint.b, 0.f, 1.f)};
	m_density = density;
	m_minHeight = minHeight;
	m_maxHeight = maxHeight;
	m_drawDistance = drawDistance;
	m_seed = seed;
	m_layer = terrainLayer;
	++m_revision;
	return true;
}

bool Terrain::setGrass(TerrainGrass* settings)
{
	if (!m_patchSize) return false;
	for (auto* tile : group())
	{
		if (tile->m_grass.get() == settings) continue;
		tile->m_grass = settings;
		if (settings && tile->m_grassDensity.empty())
			tile->m_grassDensity.resize(tile->m_heights.size());
		if (!settings) tile->m_visibleGrass = 0;
		for (auto& p : tile->m_patches)
		{
			p.grassDirty = true;
			if (!settings && p.grassNode)
			{
				p.grassNode->removeFromParent();
				p.grassNode = nullptr;
				p.grassCount = 0;
			}
		}
	}
	return true;
}

bool Terrain::fillGrass(float density)
{
	if (!m_grass || !(density >= 0.f && density <= 1.f)) return false;
	for (auto* tile : group())
	{
		std::fill(tile->m_grassDensity.begin(), tile->m_grassDensity.end(), density);
		for (auto& p : tile->m_patches) p.grassDirty = true;
	}
	return true;
}

bool Terrain::paintGrass(float x, float z, float radius, float delta)
{
	if (!m_grass || !(delta >= -1.f && delta <= 1.f) || delta == 0.f) return false;
	return brush(x, z, radius, delta, Edit::Grass);
}

float Terrain::grassDensity(int x, int z) const
{
	return !m_grassDensity.empty() && validSample(x, z) ? m_grassDensity[index(x, z)] : 0.f;
}

void Terrain::writeGrass(int x, int z, float density)
{
	// Preserve the mask when grass is disabled so it can be re-enabled later.
	if (m_grassDensity.empty())
	{
		if (density == 0.f) return;
		m_grassDensity.resize(m_heights.size());
	}
	auto& sample = m_grassDensity[index(x, z)];
	if (sample == density) return;
	sample = density;
	invalidate(x, z, Edit::Grass);
}

float Terrain::renderedHeight(float x, float z, int patchX, int patchZ, int lod) const
{
	const int step = 1 << lod;
	const int startX = patchX * m_patchSize, startZ = patchZ * m_patchSize;
	const int cellX = std::min(int((x - startX) / step) * step, m_patchSize - step);
	const int cellZ = std::min(int((z - startZ) / step) * step, m_patchSize - step);
	const int sx = startX + cellX, sz = startZ + cellZ;
	const float u = (x - sx) / step, v = (z - sz) / step;
	const bool west = cellX == 0, east = cellX + step == m_patchSize;
	const bool north = cellZ == 0, south = cellZ + step == m_patchSize;
	if (step == 1 || !(west || east || north || south))
	{
		const float a = height(sx, sz), diagonal = height(sx + step, sz + step);
		if (v >= u) return (1.f - v) * a + (v - u) * height(sx, sz + step) + u * diagonal;
		return (1.f - u) * a + (u - v) * height(sx + step, sz) + v * diagonal;
	}

	// Terrain's coarse boundary cells are fans. Interpolate along the ray from
	// the cell center to the perimeter of that same fan.
	const float du = u * 2.f - 1.f, dv = v * 2.f - 1.f;
	const float t = std::max(std::abs(du), std::abs(dv));
	const float center = height(sx + step / 2, sz + step / 2);
	if (t == 0.f) return center;
	const bool xEdge = std::abs(du) >= std::abs(dv);
	const bool refined = xEdge ? (du > 0.f ? east : west) : (dv > 0.f ? south : north);
	const int stride = refined ? 1 : step;
	const float along = std::clamp(0.5f + 0.5f * (xEdge ? dv : du) / t, 0.f, 1.f) * step;
	const int first = std::min(int(along / stride) * stride, step - stride);
	const int fixed = (xEdge ? du : dv) > 0.f ? step : 0;
	const auto boundary = [&](int i) { return xEdge ? height(sx + fixed, sz + i) : height(sx + i, sz + fixed); };
	return std::lerp(center, std::lerp(boundary(first), boundary(first + stride), (along - first) / stride), t);
}

bool Terrain::rebuildGrass(SDL_GPUDevice* device, Patch& p, int patchX, int patchZ, int lod)
{
	const float side = m_patchSize * m_spacing;
	const int candidates = int(std::min(std::ceil(double(m_grass->m_density) * side * side), double(maxGrassPerPatch)));
	const uint32_t stride = 1u << lod;
	const auto translation = origin();
	const uint32_t key = mix(uint32_t(m_grass->m_seed)) ^ mix(std::bit_cast<uint32_t>(translation.x)) ^
		mix(std::bit_cast<uint32_t>(translation.z) + 31) ^ mix(uint32_t(patchX) + 79) ^ mix(uint32_t(patchZ) + 857);
	struct Vertex { Vector3 position, normal; Vector2 uv; Vector3 color; };
	static_assert(sizeof(Vertex) == 11 * sizeof(float));
	std::vector<Vertex> vertices;
	std::vector<uint32_t> indices;
	AABB bounds;
	int clumps = 0;
	const int startX = patchX * m_patchSize, startZ = patchZ * m_patchSize;
	const int endX = startX + m_patchSize, endZ = startZ + m_patchSize;
	const float bladeWidth = 0.25f * m_grass->m_maxHeight;
	for (uint32_t i = 0; i < uint32_t(candidates); i += stride)
	{
		const uint32_t seed = mix(key + i * 0x9e3779b9u);
		const float x = std::min(float(startX) + unit(seed) * m_patchSize, std::nextafter(float(endX), float(startX)));
		const float z = std::min(float(startZ) + unit(seed + 1) * m_patchSize, std::nextafter(float(endZ), float(startZ)));
		const int sx = std::min(int(x), endX - 1), sz = std::min(int(z), endZ - 1);
		const auto bilinear = [&](const auto& sample) {
			return std::lerp(std::lerp(sample(sx, sz), sample(sx + 1, sz), x - sx),
				std::lerp(sample(sx, sz + 1), sample(sx + 1, sz + 1), x - sx), z - sz);
		};
		float mask = bilinear([&](int gx, int gz) { return grassDensity(gx, gz); });
		if (m_grass->m_layer >= 0)
			mask *= bilinear([&](int gx, int gz) { return layerWeight(gx, gz, m_grass->m_layer); });
		if (unit(seed + 2) >= mask) continue;

		const float angle = unit(seed + 3) * 6.2831853f;
		const float height = std::lerp(m_grass->m_minHeight, m_grass->m_maxHeight, unit(seed + 4));
		const float width = std::min(height * 0.25f, bladeWidth);
		const float px = x * m_spacing, pz = z * m_spacing;
		const float py = renderedHeight(x, z, patchX, patchZ, p.lod);
		const float shade = 0.72f + 0.28f * unit(seed + 5);
		const auto tint = m_grass->m_tint.toVector3();
		for (float direction : {angle, angle + 1.5707963f})
		{
			const float vx = std::cos(direction) * width, vz = std::sin(direction) * width;
			const float base = py - height * 0.08f;
			const uint32_t first = uint32_t(vertices.size());
			const Vector3 points[]{{px - vx, base, pz - vz}, {px + vx, base, pz + vz},
				{px + vx * 0.5f, py + height, pz + vz * 0.5f}};
			for (int v = 0; v < 3; ++v)
			{
				const float value = shade * (v == 2 ? 1.f : 0.65f);
				vertices.push_back({points[v], {0, 1, 0}, {0.5f, 0.5f}, {tint.x * value, tint.y * value, tint.z * value}});
				bounds.include(points[v]);
			}
			indices.insert(indices.end(), {first, first + 1, first + 2});
		}
		++clumps;
	}

	SharedPtr<Mesh> mesh;
	if (!indices.empty())
	{
		if (!m_grassMaterial)
		{
			const uint8_t white[] = {255, 255, 255, 255};
			auto texture = Texture2D::uploadRGBA(device, white, 1, 1);
			auto sampler = GpuSampler::linearRepeat(device);
			if (!texture || !sampler) return false;
			m_grassMaterial = makeShared<Material>();
			m_grassMaterial->doubleSided = true;
			m_grassMaterial->map = texture;
			m_grassMaterial->sampler = sampler;
		}
		MeshVertexBufferLayout layout;
		for (auto attr : {VertexAttr::Position, VertexAttr::Normal, VertexAttr::Uv0, VertexAttr::Color}) layout.add(attr);
		mesh = Mesh::create(device, layout, vertices.data(), uint32_t(vertices.size() * sizeof(Vertex)),
			indices.data(), uint32_t(indices.size() * sizeof(uint32_t)));
		if (!mesh) return false;
		mesh->setBounds(bounds);
		mesh->materials.push_back(m_grassMaterial);
		mesh->primitives.push_back({0, uint32_t(indices.size()), 0});
		if (!p.grassNode)
		{
			p.grassNode = makeShared<Node>();
			p.grassNode->setEditorVisible(false);
			p.grassNode->setName("Grass Patch");
			p.grassNode->createComponent<InstancedMeshDrawable>();
			getNode()->addChild(p.grassNode.get());
		}
	}
	if (p.grassNode) p.grassNode->getComponent<InstancedMeshDrawable>()->setMesh(mesh.get());
	p.grassCount = clumps;
	p.grassLod = lod;
	p.grassTerrainLod = p.lod;
	p.grassDirty = false;
	return true;
}

void Terrain::prepareGrass(Scene& scene, SDL_GPUDevice* device, Patch& p, int x, int z, const Matrix& world)
{
	const auto hide = [&] {
		if (p.grassNode) p.grassNode->getComponent<InstancedMeshDrawable>()->setDrawable(false);
	};
	if (!m_grass || p.lod < 0)
	{
		hide();
		return;
	}

	auto min = p.bounds.min(), max = p.bounds.max();
	const float padding = m_grass->m_maxHeight;
	min.y -= padding * 0.08f;
	max.y += padding;
	min.x -= padding * 0.25f;
	min.z -= padding * 0.25f;
	max.x += padding * 0.25f;
	max.z += padding * 0.25f;
	const auto bounds = AABB::from(min, max).transform(world);
	min = bounds.min();
	max = bounds.max();
	const auto& eye = scene.Eye();
	const float distance = std::hypot(eye.x - std::clamp(eye.x, min.x, max.x),
		eye.y - std::clamp(eye.y, min.y, max.y), eye.z - std::clamp(eye.z, min.z, max.z));
	if (distance >= m_grass->m_drawDistance || !scene.sees(bounds))
	{
		hide();
		return;
	}

	const float normalized = distance / m_grass->m_drawDistance;
	const int lod = normalized < 0.4f ? 0 : normalized < 0.7f ? 1 : 2;
	if ((p.grassDirty || p.grassLod != lod || p.grassTerrainLod != p.lod) && !rebuildGrass(device, p, x, z, lod))
	{
		hide();
		return;
	}
	if (p.grassCount && p.grassNode)
	{
		p.grassNode->getComponent<InstancedMeshDrawable>()->setDrawable(true);
		m_visibleGrass += p.grassCount;
	}
}
