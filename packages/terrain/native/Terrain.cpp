#include "Renderer.h"
#include "Terrain.h"
#include "StaticMeshRenderer.h"
#include "Scene.h"
#include "LayeredMaterial.h"
#include <algorithm>
#include <bit>
#include <cmath>
#include <cstring>
#include <cglm/ray.h>

namespace {

bool validHeight(double value)
{
	return std::isfinite(value) && std::abs(value) <= 1e6;
}

bool translated(const Matrix& matrix)
{
	const Matrix identity;
	for (int column = 0; column < 3; ++column)
		for (int row = 0; row < 3; ++row)
			if (!(std::abs(matrix.v[column][row] - identity.v[column][row]) <= 1e-5f))
				return false;
	return true;
}


struct Sample { int x, z; };

template <class Emit> void terrainTriangles(int size, int lod, Emit emit)
{
	const int step = 1 << lod;
	for (int z = 0; z < size; z += step)
		for (int x = 0; x < size; x += step)
		{
			const int right = x + step, bottom = z + step;
			if (step == 1 || (x > 0 && z > 0 && right < size && bottom < size))
			{
				emit({x, z}, {x, bottom}, {right, bottom});
				emit({x, z}, {right, bottom}, {right, z});
				continue;
			}
			// Keep the same boundary vertices at every LOD, including for ray picking.
			const Sample center{x + step / 2, z + step / 2};
			const auto fan = [&](int px, int pz, int ux, int uz, bool edge) {
				const int stride = edge ? 1 : step;
				Sample previous{px, pz};
				for (int i = stride; i <= step; i += stride)
				{
					const Sample next{px + ux * i, pz + uz * i};
					emit(center, previous, next);
					previous = next;
				}
			};
			fan(x, z, 0, 1, x == 0);
			fan(x, bottom, 1, 0, bottom == size);
			fan(right, bottom, 0, -1, right == size);
			fan(right, z, -1, 0, z == 0);
		}
}

}

void Terrain::clearData()
{
	while (!m_neighbors.empty())
	{
		if (auto* neighbor = m_neighbors.back().get()) disconnect(neighbor);
		else m_neighbors.pop_back();
	}
	clearPatches();
	m_patches.clear();
	++m_heightRevision;
	m_data = nullptr;
	m_layers = {};
	m_cellsX = m_cellsZ = m_patchSize = m_columns = m_rows = 0;
}

bool Terrain::configure(int cellsX, int cellsZ, float spacing, int patchSize)
{
	auto data = makeShared<TerrainData>();
	return data->resize(cellsX, cellsZ, spacing, patchSize) && setData(data.get());
}

bool Terrain::setData(TerrainData* data)
{
	if (!data || group().size() != 1) return false;
	clearPatches();
	// Each tile has an editable native working copy, isolated from the asset cache and play mode.
	m_data = data->clone();
	m_layers = {};
	m_cellsX = data->cellsX();
	m_cellsZ = data->cellsZ();
	m_spacing = data->spacing();
	m_patchSize = data->patchSize();
	m_columns = m_cellsX / m_patchSize;
	m_rows = m_cellsZ / m_patchSize;
	m_lodLevels = std::bit_width(unsigned(m_patchSize));
	m_lodDistance = m_spacing * m_patchSize * 2.f;
	m_patches.clear();
	m_patches.resize(data->m_plants.size());
	++m_heightRevision;
	for (auto& p : m_patches) p.heightRevision = m_heightRevision;
	m_prototypes.resize(data->prototypeCount());
	return true;
}

SharedPtr<TerrainData> Terrain::snapshotData() const
{
	return m_data ? m_data->clone() : nullptr;
}

bool Terrain::setLod(int levels, float distance)
{
	if (!m_patchSize || levels < 1 || levels > int(std::bit_width(unsigned(m_patchSize))) ||
		!std::isfinite(distance) || distance <= 0.f) return false;
	m_lodLevels = levels;
	m_lodDistance = distance;
	return true;
}

void Terrain::onNodeSet(Node* node)
{
	if (!node) clearPatches();
}

void Terrain::onSceneSet(Scene* scene)
{
	if (m_registeredScene == scene) return;
	if (m_registeredScene) m_registeredScene->removeRenderPreparation(this);
	m_registeredScene = scene;
	if (scene) scene->addRenderPreparation(this);
}

void Terrain::clearPatches()
{
	m_prototypes.clear();
	for (auto& p : m_patches)
	{
		if (p.node) p.node->removeFromParent();
		p = Patch{};
	}
}

bool Terrain::validSample(int x, int z) const
{
	return m_patchSize && x >= 0 && z >= 0 && x <= m_cellsX && z <= m_cellsZ;
}

size_t Terrain::index(int x, int z) const
{
	return size_t(z) * (m_cellsX + 1) + x;
}

Terrain::Patch* Terrain::patch(int x, int z)
{
	return x >= 0 && z >= 0 && x < m_columns && z < m_rows
		? &m_patches[size_t(z) * m_columns + x] : nullptr;
}

int Terrain::patchLod(int x, int z) const
{
	return x >= 0 && z >= 0 && x < m_columns && z < m_rows ? m_patches[size_t(z) * m_columns + x].lod : -1;
}

float Terrain::height(int x, int z) const
{
	return validSample(x, z) ? m_data->m_heights[index(x, z)] : 0.f;
}

float Terrain::layerWeight(int x, int z, int layer) const
{
	return validSample(x, z) && layer >= 0 && layer < layerCount ? m_data->m_weights[index(x, z)][layer] : 0.f;
}

Float32Array Terrain::sampleSurface(float worldX, float worldZ) const
{
	if (!brushEditable()) return {};
	const auto offset = origin();
	const float x = (worldX - offset.x) / m_spacing, z = (worldZ - offset.z) / m_spacing;
	if (!(x >= 0 && z >= 0 && x <= m_cellsX && z <= m_cellsZ)) return {};
	const int i = std::min(int(x), m_cellsX - 1), j = std::min(int(z), m_cellsZ - 1);
	const float u = x - i, v = z - j;
	const auto& a = m_data->m_weights[index(i, j)];
	const auto& b = m_data->m_weights[index(i + 1, j)];
	const auto& c = m_data->m_weights[index(i, j + 1)];
	const auto& d = m_data->m_weights[index(i + 1, j + 1)];
	Float32Array result(1 + layerCount);
	result[0] = offset.y + renderedHeight(x, z, i / m_patchSize, j / m_patchSize, 0);
	for (int k = 0; k < layerCount; ++k)
		result[k + 1] = std::lerp(std::lerp(a[k], b[k], u), std::lerp(c[k], d[k], u), v);
	return result;
}

void Terrain::invalidate(int x, int z, Edit edit)
{
	if (!m_patchSize || x < -1 || z < -1 || x > m_cellsX + 1 || z > m_cellsZ + 1) return;
	// Include samples used by either side of a patch edge and by its central-difference normal.
	const int margin = edit == Edit::Height ? 1 : 0;
	const auto first = [&](int sample) { return std::max(0, (sample - margin - 1) / m_patchSize); };
	const auto last = [&](int sample) { return (sample + margin) / m_patchSize; };
	for (int pz = first(z); pz <= std::min(last(z), m_rows - 1); ++pz)
		for (int px = first(x); px <= std::min(last(x), m_columns - 1); ++px)
		{
			auto& p = *patch(px, pz);
			if (edit == Edit::Height)
			{
				p.geometryDirty = true;
				p.heightRevision = m_heightRevision;
			}
			if (edit == Edit::Surface) p.paintDirty = true;
		}
}

void Terrain::writeHeight(int x, int z, float value)
{
	auto& sample = m_data->m_heights[index(x, z)];
	if (sample == value) return;
	sample = value;
	++m_heightRevision;
	invalidate(x, z, Edit::Height);
}

void Terrain::writeWeights(int x, int z, const Weights& value)
{
	auto& sample = m_data->m_weights[index(x, z)];
	if (sample == value) return;
	sample = value;
	invalidate(x, z, Edit::Surface);
}

Vector3 Terrain::origin() const
{
	const Matrix matrix = getNode() ? getNode()->worldMatrix() : Matrix::identity();
	return {matrix._41, matrix._42, matrix._43};
}

bool Terrain::offset(const Terrain& other, int& x, int& z) const
{
	if (&other == this)
	{
		x = z = 0;
		return true;
	}
	if (!m_patchSize || !other.m_patchSize || m_spacing != other.m_spacing ||
		!getNode() || !other.getNode() || getScene() != other.getScene() ||
		!translated(getNode()->worldMatrix()) || !translated(other.getNode()->worldMatrix())) return false;
	const Vector3 a = origin(), b = other.origin();
	const float dx = (b.x - a.x) / m_spacing, dz = (b.z - a.z) / m_spacing;
	if (!(std::abs(dx) < 1e8f && std::abs(dz) < 1e8f && std::abs(a.y - b.y) < 1e-4f)) return false;
	x = static_cast<int>(std::lround(dx));
	z = static_cast<int>(std::lround(dz));
	return std::abs(dx - x) < 1e-3f && std::abs(dz - z) < 1e-3f;
}

bool Terrain::adjacent(const Terrain& other) const
{
	int x, z;
	if (!offset(other, x, z) || &other == this) return false;
	return (z == 0 && m_cellsZ == other.m_cellsZ && (x == m_cellsX || x == -other.m_cellsX)) ||
		(x == 0 && m_cellsX == other.m_cellsX && (z == m_cellsZ || z == -other.m_cellsZ));
}

std::vector<Terrain*> Terrain::group()
{
	std::vector<Terrain*> result{this};
	for (size_t i = 0; i < result.size(); ++i)
	{
		auto* tile = result[i];
		for (size_t j = 0; j < tile->m_neighbors.size();)
		{
			auto* neighbor = tile->m_neighbors[j].get();
			if (!neighbor)
			{
				tile->m_neighbors.erase(tile->m_neighbors.begin() + j);
				for (auto& patch : tile->m_patches) patch.geometryDirty = true;
				continue;
			}
			if (!tile->adjacent(*neighbor))
			{
				tile->disconnect(neighbor);
				continue;
			}
			++j;
			if (std::find(result.begin(), result.end(), neighbor) == result.end())
				result.push_back(neighbor);
		}
	}
	return result;
}

bool Terrain::connect(Terrain* other)
{
	if (!other || !adjacent(*other)) return false;
	for (int i = 0; i < layerCount; ++i)
		if (m_layers[i].get() != other->m_layers[i].get()) return false;

	const auto first = group(), second = other->group();
	const auto existing = std::find_if(m_neighbors.begin(), m_neighbors.end(), [&](const auto& n) { return n.get() == other; });
	if (existing != m_neighbors.end()) return true;

	// Overlapping tiles make a shared sample and its normal ambiguous.
	const bool joining = std::find(first.begin(), first.end(), other) == first.end();
	if (joining)
	{
		for (auto* a : first)
			for (auto* b : second)
			{
				int x, z;
				if (!a->offset(*b, x, z) ||
					(std::max(0, x) < std::min(a->m_cellsX, x + b->m_cellsX) &&
					 std::max(0, z) < std::min(a->m_cellsZ, z + b->m_cellsZ))) return false;
			}
	}
	m_neighbors.emplace_back(other);
	other->m_neighbors.emplace_back(this);
	if (joining)
		for (auto* from : first)
			for (auto* to : second) from->copyBorderTo(*to);
	for (auto* tile : group())
		for (auto& p : tile->m_patches) p.geometryDirty = true;
	return true;
}

bool Terrain::initializeNeighbor(Terrain* source)
{
	if (!source || !source->m_data || m_data || !getNode() || !source->brushEditable()) return false;
	if (!configure(source->m_cellsX, source->m_cellsZ, source->m_spacing, source->m_patchSize)) return false;
	m_data->m_layers = source->m_data->m_layers;
	m_data->m_prototypes = source->m_data->m_prototypes;
	m_layers = source->m_layers;
	m_prototypes = source->m_prototypes;
	if (source->connect(this)) return true;
	clearData();
	return false;
}

void Terrain::fillFromNeighbors(bool mirror)
{
	struct Edge { Terrain* tile; int x, z; };
	std::vector<Edge> edges;
	for (const auto& neighbor : m_neighbors)
	{
		auto* tile = neighbor.get();
		int x, z;
		if (tile && adjacent(*tile) && offset(*tile, x, z)) edges.push_back({tile, x, z});
	}
	if (edges.empty()) return;

	// Shared edges keep the exact samples copied by connect. Blend the interior
	// by inverse squared distance, reading either the edge or its reflection.
	for (int z = 0; z <= m_cellsZ; ++z)
		for (int x = 0; x <= m_cellsX; ++x)
		{
			double sum = 0, total = 0;
			bool shared = false;
			for (const auto& edge : edges)
			{
				const int distance = edge.x < 0 ? x : edge.x > 0 ? m_cellsX - x :
					edge.z < 0 ? z : m_cellsZ - z;
				if (!distance) { shared = true; break; }
				const int inset = mirror ? distance : 0;
				const int sx = edge.x < 0 ? edge.tile->m_cellsX - inset : edge.x > 0 ? inset : x;
				const int sz = edge.z < 0 ? edge.tile->m_cellsZ - inset : edge.z > 0 ? inset : z;
				const double weight = 1.0 / (distance * distance);
				sum += weight * edge.tile->height(std::clamp(sx, 0, edge.tile->m_cellsX), std::clamp(sz, 0, edge.tile->m_cellsZ));
				total += weight;
			}
			if (!shared) writeHeight(x, z, float(sum / total));
		}
	// A diagonal tile may own a corner without sharing a full edge.
	for (auto* tile : group())
		if (tile != this) tile->copyBorderTo(*this);
}

void Terrain::disconnect(Terrain* other)
{
	if (!other) return;
	std::erase_if(m_neighbors, [&](const auto& n) { return !n.get() || n.get() == other; });
	std::erase_if(other->m_neighbors, [&](const auto& n) { return !n.get() || n.get() == this; });
	for (auto* tile : {this, other})
		for (auto& p : tile->m_patches) p.geometryDirty = true;
}

void Terrain::copyBorderTo(Terrain& target)
{
	int dx, dz;
	if (!offset(target, dx, dz)) return;
	const int x0 = std::max(0, dx), x1 = std::min(m_cellsX, dx + target.m_cellsX);
	const int z0 = std::max(0, dz), z1 = std::min(m_cellsZ, dz + target.m_cellsZ);
	for (int z = z0; z <= z1; ++z)
		for (int x = x0; x <= x1; ++x)
		{
			target.writeHeight(x - dx, z - dz, height(x, z));
			target.writeWeights(x - dx, z - dz, m_data->m_weights[index(x, z)]);
			target.invalidate(x - dx, z - dz, Edit::Height);
		}
}

void Terrain::copyBorders()
{
	for (auto* tile : group())
		if (tile != this) copyBorderTo(*tile);
}

bool Terrain::setHeight(int x, int z, float value)
{
	if (!validSample(x, z) || !validHeight(value)) return false;
	for (auto* tile : group())
	{
		int dx, dz;
		if (!offset(*tile, dx, dz)) continue;
		const int tx = x - dx, tz = z - dz;
		if (tile->validSample(tx, tz)) tile->writeHeight(tx, tz, value);
		else tile->invalidate(tx, tz, Edit::Height);
	}
	return true;
}

// Export snapshots so writes cannot bypass validation and patch invalidation.
Float32Array Terrain::heights() const
{
	if (!m_data) return {};
	Float32Array result(m_data->m_heights.size());
	std::ranges::copy(m_data->m_heights, result.values().begin());
	return result;
}

bool Terrain::setHeights(const Float32Array& input)
{
	const auto heights = input.values();
	if (!m_patchSize || heights.size() != m_data->m_heights.size() ||
		!std::all_of(heights.begin(), heights.end(), validHeight)) return false;
	std::copy(heights.begin(), heights.end(), m_data->m_heights.begin());
	++m_heightRevision;
	for (auto& p : m_patches) { p.geometryDirty = true; p.heightRevision = m_heightRevision; }
	copyBorders();
	return true;
}

Float32Array Terrain::weights() const
{
	if (!m_data) return {};
	Float32Array result(m_data->m_weights.size() * layerCount);
	auto out = result.values().begin();
	for (const auto& sample : m_data->m_weights)
		out = std::copy(sample.begin(), sample.end(), out);
	return result;
}

bool Terrain::setWeights(const Float32Array& input)
{
	const auto values = input.values();
	if (!m_patchSize || values.size() != m_data->m_weights.size() * layerCount ||
		!std::all_of(values.begin(), values.end(), [](float v) { return v >= 0.f && v <= 1.f; }))
		return false;
	for (size_t i = 0; i < m_data->m_weights.size(); ++i)
		std::copy_n(values.begin() + i * layerCount, layerCount, m_data->m_weights[i].begin());
	for (auto& p : m_patches) p.paintDirty = true;
	copyBorders();
	return true;
}

Node* Terrain::neighborNode(int index) const
{
	const auto* tile = index >= 0 && index < neighborCount() ? m_neighbors[index].get() : nullptr;
	return tile ? tile->getNode() : nullptr;
}

bool Terrain::setLayer(int slot, TerrainLayer* layer)
{
	if (slot < 0 || slot >= layerCount) return false;
	for (auto* tile : group())
	{
		tile->m_layers[slot] = layer;
		for (auto& p : tile->m_patches) p.paintDirty = true;
	}
	return true;
}

bool Terrain::sculpt(float x, float z, float radius, float delta)
{
	return brush(x, z, radius, delta, Edit::Height);
}

bool Terrain::smooth(float x, float z, float radius, float strength)
{
	return strength > 0 && strength <= 1 && brush(x, z, radius, strength, Edit::Smooth);
}

bool Terrain::flatten(float x, float z, float radius, float strength, float target)
{
	return validHeight(target) && strength > 0 && strength <= 1 &&
		brush(x, z, radius, strength, Edit::Flatten, 0, target);
}

bool Terrain::paint(float x, float z, float radius, int layer, float strength)
{
	if (layer < 0 || layer >= layerCount || !m_layers[layer] || !(strength > 0.f && strength <= 1.f)) return false;
	return brush(x, z, radius, strength, Edit::Surface, layer);
}

bool Terrain::brushEditable() const
{
	return m_patchSize && getNode() && translated(getNode()->worldMatrix());
}

Float32Array Terrain::raycast(const Vector3& rayOrigin, const Vector3& direction, bool includeNeighbors)
{
	if (!brushEditable()) return {};
	for (int i = 0; i < 3; ++i)
		if (!std::isfinite(rayOrigin.v[i]) || !std::isfinite(direction.v[i])) return {};
	const float length = std::hypot(direction.x, direction.y, direction.z);
	if (!(length > 0.f && std::isfinite(length))) return {};
	Vector3 ray{direction.x / length, direction.y / length, direction.z / length};
	float hit = 1e30f;
	for (auto* tile : includeNeighbors ? group() : std::vector<Terrain*>{this})
	{
		const auto offset = tile->origin();
		Vector3 eye{rayOrigin.x - offset.x, rayOrigin.y - offset.y, rayOrigin.z - offset.z};
		const int size = tile->m_patchSize;
		const float spacing = tile->m_spacing;
		for (int z = 0; z < tile->m_rows; ++z)
			for (int x = 0; x < tile->m_columns; ++x)
			{
				const auto& p = *tile->patch(x, z);
				const int baseX = x * size, baseZ = z * size;
				// Pending height edits can extend outside a previously rendered patch.
				const AABB bounds = p.geometryDirty ? AABB::from(
					{baseX * spacing, -1e6f, baseZ * spacing},
					{(baseX + size) * spacing, 1e6f, (baseZ + size) * spacing}) : p.bounds;
				float entry;
				if (!bounds.ray(eye, ray, entry) || entry > hit) continue;
				const auto point = [&](Sample sample) {
					const int gx = baseX + sample.x, gz = baseZ + sample.z;
					return Vector3(gx * spacing, tile->height(gx, gz), gz * spacing);
				};
				terrainTriangles(size, p.geometryDirty ? 0 : std::max(0, p.lod), [&](Sample a, Sample b, Sample c) {
					auto va = point(a), vb = point(b), vc = point(c);
					float distance;
					if (glm_ray_triangle(eye.v, ray.v, va.v, vb.v, vc.v, &distance) && distance < hit)
						hit = distance;
				});
			}
	}
	if (hit == 1e30f) return {};
	Float32Array result(3);
	for (int i = 0; i < 3; ++i) result[i] = rayOrigin.v[i] + ray.v[i] * hit;
	return result;
}

bool Terrain::brush(float x, float z, float radius, float amount, Edit edit, int layer, float target)
{
	if (!brushEditable() ||
		!std::isfinite(x) || !std::isfinite(z) || !std::isfinite(radius) || radius <= 0.f || !validHeight(amount)) return false;
	// Queue smoothing so every sample, including shared edges, reads the same surface.
	struct Sample { Terrain* tile; int x, z; float value; };
	std::vector<Sample> smoothed;
	bool changed = false;
	const auto base = origin();
	for (auto* tile : group())
	{
		int dx, dz;
		if (!offset(*tile, dx, dz)) continue;
		const double startX = double(base.x) + dx * double(m_spacing);
		const double startZ = double(base.z) + dz * double(m_spacing);
		const auto limits = [&](double center, double origin, int end) {
			const auto grid = [&](double v) { return std::clamp((v - origin) / m_spacing, -2.0, double(end + 2)); };
			return std::pair{std::max(-1, int(std::ceil(grid(center - radius)))),
				std::min(end + 1, int(std::floor(grid(center + radius))))};
		};
		const auto [x0, x1] = limits(x, startX, tile->m_cellsX);
		const auto [z0, z1] = limits(z, startZ, tile->m_cellsZ);
		for (int sz = z0; sz <= z1; ++sz)
			for (int sx = x0; sx <= x1; ++sx)
			{
				const double distance = std::hypot(double(base.x) + (dx + sx) * double(m_spacing) - x,
					double(base.z) + (dz + sz) * double(m_spacing) - z);
				if (distance >= radius) continue;
				if (!tile->validSample(sx, sz))
				{
					if (edit != Edit::Surface) tile->invalidate(sx, sz, Edit::Height);
					continue;
				}
				const float weight = float(1.0 - distance / radius) * amount;
				if (edit == Edit::Height)
				{
					const float value = std::clamp(tile->height(sx, sz) + weight, -1e6f, 1e6f);
					tile->writeHeight(sx, sz, value);
				}
				else if (edit == Edit::Smooth)
				{
					const float center = tile->height(sx, sz);
					const float average = (tile->readNeighbor(sx - 1, sz, center) + tile->readNeighbor(sx + 1, sz, center) +
						tile->readNeighbor(sx, sz - 1, center) + tile->readNeighbor(sx, sz + 1, center)) * 0.25f;
					smoothed.push_back({tile, sx, sz, std::lerp(center, average, weight)});
				}
				else if (edit == Edit::Flatten)
					tile->writeHeight(sx, sz, std::lerp(tile->height(sx, sz), target, weight));
				else
				{
					Weights weights = tile->m_data->m_weights[tile->index(sx, sz)];
					for (float& entry : weights) entry *= 1.f - weight;
					weights[layer] += weight;
					tile->writeWeights(sx, sz, weights);
				}
				changed = true;
			}
	}
	for (const auto& sample : smoothed) sample.tile->writeHeight(sample.x, sample.z, sample.value);
	return changed;
}

float Terrain::readNeighbor(int x, int z, float fallback)
{
	if (validSample(x, z)) return height(x, z);
	if (m_neighbors.empty()) return fallback;
	for (auto* tile : group())
	{
		int dx, dz;
		if (tile != this && offset(*tile, dx, dz) && tile->validSample(x - dx, z - dz))
			return tile->height(x - dx, z - dz);
	}
	return fallback;
}

void Terrain::patchBounds(Patch& p, int x, int z)
{
	const int baseX = x * m_patchSize, baseZ = z * m_patchSize;
	float minY = height(baseX, baseZ), maxY = minY;
	for (int dz = 0; dz <= m_patchSize; ++dz)
		for (int dx = 0; dx <= m_patchSize; ++dx)
		{
			const float y = height(baseX + dx, baseZ + dz);
			minY = std::min(minY, y);
			maxY = std::max(maxY, y);
		}
	p.bounds = AABB::from({baseX * m_spacing, minY, baseZ * m_spacing},
		{(baseX + m_patchSize) * m_spacing, maxY, (baseZ + m_patchSize) * m_spacing});
	p.meshes.clear();
	p.lod = -1;
	p.geometryDirty = false;
}

bool Terrain::bake(SDL_GPUDevice* device, Patch& p, int x, int z)
{
	// The GPU interpolates the four weights between neighboring terrain samples.
	const int side = m_patchSize + 1;
	std::vector<uint8_t> pixels(size_t(side) * side * 4);
	for (int row = 0; row < side; ++row)
		for (int column = 0; column < side; ++column)
		{
			const auto& weights = m_data->m_weights[index(x * m_patchSize + column, z * m_patchSize + row)];
			for (int i = 0; i < layerCount; ++i)
				pixels[(size_t(row) * side + column) * 4 + i] = uint8_t(std::lround(weights[i] * 255.f));
		}
	auto texture = Texture2D::uploadRGBA(device, pixels.data(), side, side);
	if (!texture) return false;
	if (!p.material) p.material = makeShared<LayeredMaterial>();
	auto& material = static_cast<LayeredMaterial&>(*p.material);
	material.map = texture;
	for (int i = 0; i < layerCount; ++i)
	{
		auto* layer = m_layers[i].get();
		const auto tint = layer ? layer->tint() : Color(1, 1, 1);
		material.textures[i] = layer ? layer->m_map : nullptr;
		material.tintScale[i] = {tint.r, tint.g, tint.b, layer ? 1.f / layer->repeat() : 1.f};
	}
	p.paintDirty = false;
	return true;
}

SharedPtr<Mesh> Terrain::buildMesh(SDL_GPUDevice* device, const Patch& p, int x, int z, int lod)
{
	struct Vertex
	{
		Vector3 position, normal;
		Vector2 uv;
		Vector3 color;
	};
	const int baseX = x * m_patchSize, baseZ = z * m_patchSize;
	const int side = m_patchSize + 1;
	std::vector<Vertex> vertices;
	std::vector<uint32_t> indices;
	std::vector<int> vertexIds(size_t(side) * side, -1);

	const auto vertex = [&](int dx, int dz) {
		int& id = vertexIds[size_t(dz) * side + dx];
		if (id >= 0) return uint32_t(id);
		id = int(vertices.size());
		const int sx = baseX + dx, sz = baseZ + dz;
		const float y = height(sx, sz);
		const float east = readNeighbor(sx + 1, sz, y), west = readNeighbor(sx - 1, sz, y);
		const float north = readNeighbor(sx, sz + 1, y), south = readNeighbor(sx, sz - 1, y);
		vec3 normal{west - east, 2.f * m_spacing, south - north};
		glm_vec3_normalize(normal);
		vertices.push_back({{sx * m_spacing, y, sz * m_spacing}, {normal[0], normal[1], normal[2]},
			{(dx + 0.5f) / side, (dz + 0.5f) / side}, {1, 1, 1}});
		return uint32_t(id);
	};

	terrainTriangles(m_patchSize, lod, [&](Sample a, Sample b, Sample c) {
		indices.insert(indices.end(), {vertex(a.x, a.z), vertex(b.x, b.z), vertex(c.x, c.z)});
	});

	MeshVertexBufferLayout layout;
	for (auto attr : {VertexAttr::Position, VertexAttr::Normal, VertexAttr::Uv0, VertexAttr::Color}) layout.add(attr);
	static_assert(sizeof(Vertex) == 11 * sizeof(float));
	auto mesh = Mesh::create(device, layout, vertices.data(), uint32_t(vertices.size() * sizeof(Vertex)),
		indices.data(), uint32_t(indices.size() * sizeof(uint32_t)), false);
	if (!mesh) return {};
	mesh->setBounds(p.bounds);
	mesh->subMeshes.push_back({0, uint32_t(indices.size())});
	return mesh;
}

void Terrain::prepareRender(RenderView& scene, SDL_GPUDevice* device)
{
	if (!m_patchSize || !getNode()) return;
	if (!m_neighbors.empty()) group();
	const Matrix world = getNode()->worldMatrix();
	bool needsBake = false;
	for (int i = 0; i < layerCount; ++i)
	{
		const uint64_t revision = m_layers[i] ? m_layers[i]->m_revision : 0;
		needsBake |= m_layerRevisions[i] != revision;
		m_layerRevisions[i] = revision;
	}
	if (needsBake)
		for (auto& p : m_patches) p.paintDirty = true;

	for (int z = 0; z < m_rows; ++z)
		for (int x = 0; x < m_columns; ++x)
		{
			auto& p = *patch(x, z);
			if (p.geometryDirty)
			{
				p.plantLod = -1;
				patchBounds(p, x, z);
			}
			const AABB bounds = p.bounds.transform(world);
			if (scene.sees(bounds) && (!p.paintDirty || bake(device, p, x, z)))
			{
				const auto eye = scene.eye, min = bounds.min(), max = bounds.max();
				const float distance = std::hypot(eye.x - std::clamp(eye.x, min.x, max.x),
					eye.y - std::clamp(eye.y, min.y, max.y), eye.z - std::clamp(eye.z, min.z, max.z));
				int lod = 0;
				for (float threshold = m_lodDistance; lod + 1 < m_lodLevels && distance >= threshold; threshold *= 2.f)
					++lod;
				if (p.lod != lod)
				{
					if (int(p.meshes.size()) <= lod) p.meshes.resize(lod + 1);
					if (!p.meshes[lod]) p.meshes[lod] = buildMesh(device, p, x, z, lod);
					if (p.meshes[lod])
					{
						if (!p.node)
						{
							p.node = makeShared<Node>();
							p.node->setEditorVisible(false);
							auto renderer = p.node->createComponent<StaticMeshRenderer>();
							renderer->setMaterial(0, p.material.get());
							renderer->setOrder(-1);
							getNode()->addChild(p.node.get());
						}
						p.node->getComponent<StaticMeshRenderer>()->setMesh(p.meshes[lod].get());
						p.lod = lod;
					}
				}
			}
			if (!m_data->m_plants[z * m_columns + x].empty()) preparePlants(p, x, z);
			if (p.node) p.node->setLayer(getNode()->layer());
		}
}

void terrain_init(class App&) {}
