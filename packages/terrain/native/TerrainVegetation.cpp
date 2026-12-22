#include "Terrain.h"
#include "LODGroup.h"
#include <algorithm>
#include <bit>
#include <cmath>

namespace {

constexpr int maxPlantsPerPatch = 4096;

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

namespace {

// Flatten the prefab's static renderers. All copies share meshes and materials.
bool copyMeshes(Node& source, Node* output, const Matrix& parent, bool root = true)
{
	const Matrix local = root ? parent : parent * source.local();
	bool found = false;
	for (int i = 0; i < source.componentCount(); ++i)
	{
		auto* renderer = dynamic_cast<StaticMeshRenderer*>(source.component(i));
		if (!renderer || !renderer->GetMesh()) continue;
		found = true;
		if (!output) return true;
		Node* part = output;
		if (!root)
		{
			auto child = makeShared<Node>();
			child->setEditorVisible(false);
			child->setLocal(local);
			child->setLayer(output->layer());
			output->addChild(child.get());
			part = child.get();
		}
		SharedPtr<StaticMeshRenderer> copy;
		if (auto* group = dynamic_cast<LODGroup*>(renderer))
		{
			auto lod = part->createComponent<LODGroup>();
			lod->setLowerMeshes(group->lowerMeshes());
			lod->setScreenHeights(group->screenHeights());
			lod->setFadeWidths(group->fadeWidths());
			lod->setFadeMode(group->fadeMode());
			lod->animateCrossFade = group->animateCrossFade;
			copy = lod;
		}
		else copy = part->createComponent<StaticMeshRenderer>();
		copy->setMesh(renderer->GetMesh());
		copy->setMaterials(renderer->getMaterials());
	}
	for (int i = 0; i < source.childCount(); ++i)
		if (source.child(i)->editorVisible() && copyMeshes(*source.child(i), output, local, false)) found = true;
	return found;
}

}

bool Terrain::bindPrefab(int slot, Node* prefab)
{
	if (!m_data || !m_data->valid(slot) || !prefab || prefab->contains(getNode()) ||
		!copyMeshes(*prefab, nullptr, Matrix::identity())) return false;
	if (m_prototypes[slot].get() == prefab) return true;
	m_prototypes[slot] = prefab;
	++m_placementRevision;
	for (size_t i = 0; i < m_patches.size(); ++i)
	{
		auto& p = m_patches[i];
		for (size_t j = 0; j < p.plantNodes.size(); ++j)
			if (m_data->m_plants[i][j].slot == slot && p.plantNodes[j])
			{
				p.plantNodes[j]->removeFromParent();
				p.plantNodes[j] = nullptr;
			}
		p.placementRevision = m_placementRevision;
		p.plantLod = -1;
	}
	return true;
}

Float32Array Terrain::nearbyTrees(float worldX, float worldZ, float radius) const
{
	std::vector<float> result;
	if (!m_data || !m_patchSize || !std::isfinite(radius) || radius <= 0.f) return {};
	const auto base = origin();
	const float x = worldX - base.x, z = worldZ - base.z;
	if (!std::isfinite(x) || !std::isfinite(z)) return {};
	const float size = m_patchSize * m_spacing;
	const auto cell = [size](float value, int count) {
		return int(std::clamp(value / size, 0.f, float(count - 1)));
	};
	for (int j = cell(z - radius, m_rows); j <= cell(z + radius, m_rows); ++j)
		for (int i = cell(x - radius, m_columns); i <= cell(x + radius, m_columns); ++i)
			for (const auto& plant : m_data->m_plants[j * m_columns + i])
			{
				if (m_data->m_prototypes[plant.slot].kind != "tree") continue;
				const float dx = plant.x - x, dz = plant.z - z;
				if (dx * dx + dz * dz <= radius * radius)
					result.insert(result.end(), {base.x + plant.x, base.z + plant.z, plant.scale});
			}
	return Float32Array(std::move(result));
}

bool Terrain::paintVegetation(int slot, float worldX, float worldZ, float radius, float strength)
{
	if (!brushEditable() || slot < 0 || slot >= int(m_prototypes.size()) ||
		!std::isfinite(worldX) || !std::isfinite(worldZ) || !(radius > 0 && radius <= 128) ||
		!(std::abs(strength) <= 1 && strength != 0)) return false;
	const auto& prototype = m_data->m_prototypes[slot];
	const float separation = prototype.separation;
	const auto base = origin();
	const float cx = worldX - base.x, cz = worldZ - base.z, size = m_spacing * m_patchSize;
	bool changed = false;
	if (strength < 0)
	{
		for (size_t i = 0; i < m_patches.size(); ++i)
		{
			auto& plants = m_data->m_plants[i];
			auto& nodes = m_patches[i].plantNodes;
			for (size_t j = 0; j < plants.size();)
			{
				const auto& plant = plants[j];
				if (plant.slot != slot || std::hypot(plant.x - cx, plant.z - cz) > radius)
				{
					++j;
					continue;
				}
				nodes.resize(plants.size());
				if (nodes[j]) nodes[j]->removeFromParent();
				std::swap(nodes[j], nodes.back());
				nodes.pop_back();
				plants[j] = plants.back();
				plants.pop_back();
				m_patches[i].placementRevision = ++m_placementRevision;
				changed = true;
			}
		}
		return changed;
	}
	if (!m_prototypes[slot]) return false;
	const int attempts = std::clamp(int(4 * strength * radius * radius / (separation * separation)), 1, 1024);
	uint32_t seed = mix(std::bit_cast<uint32_t>(cx)) ^ std::rotl(mix(std::bit_cast<uint32_t>(cz)), 13) ^ uint32_t(slot);
	for (int i = 0; i < attempts; ++i)
	{
		const float r = attempts == 1 ? 0.f : std::sqrt(unit(++seed)) * radius;
		const float angle = unit(++seed) * 6.283185f;
		const float x = cx + r * std::cos(angle), z = cz + r * std::sin(angle);
		if (!(x >= 0 && z >= 0 && x < m_cellsX * m_spacing && z < m_cellsZ * m_spacing)) continue;
		const int index = std::min(m_rows - 1, int(z / size)) * m_columns + std::min(m_columns - 1, int(x / size));
		auto& plants = m_data->m_plants[index];
		if (plants.size() >= maxPlantsPerPatch) continue;
		bool crowded = false;
		for (int j = std::max(0, int((z - separation) / size)); !crowded && j <= std::min(m_rows - 1, int((z + separation) / size)); ++j)
			for (int k = std::max(0, int((x - separation) / size)); !crowded && k <= std::min(m_columns - 1, int((x + separation) / size)); ++k)
				for (const auto& plant : m_data->m_plants[j * m_columns + k])
					if (plant.slot == slot && std::hypot(plant.x - x, plant.z - z) < separation)
					{
						crowded = true;
						break;
					}
		if (crowded) continue;
		plants.push_back({slot, x, z, unit(++seed) * 6.283185f, std::lerp(prototype.minScale, prototype.maxScale, unit(++seed))});
		m_patches[index].placementRevision = ++m_placementRevision;
		m_patches[index].plantLod = -1;
		changed = true;
	}
	return changed;
}

Matrix Terrain::getPlacementTransform(size_t patch, size_t instance, int lod) const
{
	const auto& plant = m_data->m_plants[patch][instance];
	const float y = renderedHeight(plant.x / m_spacing, plant.z / m_spacing, int(patch) % m_columns, int(patch) / m_columns, lod);
	auto basis = m_prototypes[plant.slot]->local();
	basis._41 = basis._42 = basis._43 = 0.f;
	return Matrix::translate({plant.x, y, plant.z}) * Matrix::rotateY(plant.yaw) *
		Matrix::scale({plant.scale, plant.scale, plant.scale}) * basis;
}

void Terrain::preparePlants(Patch& p, int x, int z)
{
	const int layer = getNode()->layer();
	if (p.lod < 0 || (p.plantLod == p.lod && p.plantLayer == layer)) return;
	const auto& plants = m_data->m_plants[z * m_columns + x];
	p.plantNodes.resize(plants.size());
	for (size_t i = 0; i < plants.size(); ++i)
	{
		const auto& plant = plants[i];
		auto& node = p.plantNodes[i];
		auto* prefab = m_prototypes[plant.slot].get();
		if (!prefab) continue;
		const bool created = !node;
		if (created)
		{
			node = makeShared<Node>();
			node->setEditorVisible(false);
			node->setLayer(layer);
			copyMeshes(*prefab, node.get(), Matrix::identity());
		}
		if (p.plantLayer != layer)
		{
			node->setLayer(layer);
			for (int child = 0; child < node->childCount(); ++child) node->child(child)->setLayer(layer);
		}
		node->setLocal(getPlacementTransform(z * m_columns + x, i, p.lod));
		if (created) p.node->addChild(node.get());
	}
	p.plantLod = p.lod;
	p.plantLayer = layer;
}
