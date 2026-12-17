#include "Terrain.h"
#include "StaticMeshRenderer.h"
#include "Scene.h"
#include "Texture2D.h"
#include <SDL3_image/SDL_image.h>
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

bool TerrainLayer::configure(const Color& tint, std::string texture, float repeat)
{
	if (!std::isfinite(repeat) || repeat < 0.001f ||
		!std::isfinite(tint.r) || !std::isfinite(tint.g) || !std::isfinite(tint.b)) return false;
	int width = 0, height = 0;
	std::vector<uint8_t> pixels;
	if (!texture.empty())
	{
		SDL_Surface* original = IMG_Load(texture.c_str());
		if (!original) return false;
		SDL_Surface* surface = SDL_ConvertSurface(original, SDL_PIXELFORMAT_RGBA32);
		SDL_DestroySurface(original);
		if (!surface) return false;
		width = surface->w;
		height = surface->h;
		if (width > 4096 || height > 4096 || width < 1 || height < 1)
		{
			SDL_DestroySurface(surface);
			return false;
		}
		pixels.resize(size_t(width) * height * 4);
		for (int row = 0; row < height; ++row)
			std::memcpy(pixels.data() + size_t(row) * width * 4,
				static_cast<const uint8_t*>(surface->pixels) + size_t(row) * surface->pitch, size_t(width) * 4);
		SDL_DestroySurface(surface);
	}
	m_tint = tint;
	m_repeat = repeat;
	m_texture = std::move(texture);
	m_width = width;
	m_height = height;
	m_pixels = std::move(pixels);
	++m_revision;
	return true;
}

Vector3 TerrainLayer::sample(float worldX, float worldZ) const
{
	if (m_pixels.empty()) return {m_tint.r, m_tint.g, m_tint.b};
	const auto pixel = [&](float coordinate, int size) {
		if (!std::isfinite(coordinate)) return 0;
		const double uv = double(coordinate) / m_repeat;
		return std::min(int((uv - std::floor(uv)) * size), size - 1);
	};
	const size_t i = (size_t(pixel(worldZ, m_height)) * m_width + pixel(worldX, m_width)) * 4;
	return {m_tint.r * m_pixels[i] / 255.f, m_tint.g * m_pixels[i + 1] / 255.f, m_tint.b * m_pixels[i + 2] / 255.f};
}

bool Terrain::configure(int cellsX, int cellsZ, float spacing, int patchSize)
{
	if (cellsX < 1 || cellsZ < 1 || cellsX > 1024 || cellsZ > 1024 ||
		patchSize < 4 || patchSize > 64 || !std::has_single_bit(unsigned(patchSize)) ||
		cellsX % patchSize || cellsZ % patchSize || !std::isfinite(spacing) || spacing < 0.001f ||
		spacing > 1e4f || group().size() != 1) return false;
	clearPatches();
	m_cellsX = cellsX;
	m_cellsZ = cellsZ;
	m_spacing = spacing;
	m_patchSize = patchSize;
	m_columns = cellsX / patchSize;
	m_rows = cellsZ / patchSize;
	m_lodLevels = std::bit_width(unsigned(patchSize));
	m_lodDistance = spacing * patchSize * 2.f;
	const size_t samples = size_t(cellsX + 1) * (cellsZ + 1);
	m_heights.assign(samples, 0.f);
	m_weights.assign(samples, Weights{1.f, 0.f, 0.f, 0.f});
	m_grassDensity.assign(m_grass ? samples : 0, 0.f);
	m_patches.clear();
	m_patches.resize(size_t(m_columns) * m_rows);
	return true;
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
	for (auto& p : m_patches)
	{
		if (p.node) p.node->removeFromParent();
		if (p.grassNode) p.grassNode->removeFromParent();
		p = Patch{};
	}
	m_visibleGrass = 0;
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
	return validSample(x, z) ? m_heights[index(x, z)] : 0.f;
}

float Terrain::layerWeight(int x, int z, int layer) const
{
	return validSample(x, z) && layer >= 0 && layer < layerCount ? m_weights[index(x, z)][layer] : 0.f;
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
			if (edit == Edit::Height) p.geometryDirty = true;
			if (edit == Edit::Surface) p.paintDirty = true;
			if (edit != Edit::Surface || (m_grass && m_grass->m_layer >= 0)) p.grassDirty = true;
		}
}

void Terrain::writeHeight(int x, int z, float value)
{
	auto& sample = m_heights[index(x, z)];
	if (sample == value) return;
	sample = value;
	invalidate(x, z, Edit::Height);
}

void Terrain::writeWeights(int x, int z, const Weights& value)
{
	auto& sample = m_weights[index(x, z)];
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
	if (!other || !adjacent(*other) || m_grass.get() != other->m_grass.get()) return false;
	for (int i = 0; i < layerCount; ++i)
		if (m_layers[i].get() != other->m_layers[i].get()) return false;

	const auto first = group(), second = other->group();
	const auto existing = std::find_if(m_neighbors.begin(), m_neighbors.end(), [&](const auto& n) { return n.get() == other; });
	if (existing != m_neighbors.end()) return true;

	// Overlapping tiles make a shared sample and its normal ambiguous.
	if (std::find(first.begin(), first.end(), other) == first.end())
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
	for (auto* tile : first) tile->copyBorders();
	for (auto* tile : group())
		for (auto& p : tile->m_patches) p.geometryDirty = true;
	return true;
}

void Terrain::disconnect(Terrain* other)
{
	if (!other) return;
	std::erase_if(m_neighbors, [&](const auto& n) { return !n.get() || n.get() == other; });
	std::erase_if(other->m_neighbors, [&](const auto& n) { return !n.get() || n.get() == this; });
	for (auto* tile : {this, other})
		for (auto& p : tile->m_patches) p.geometryDirty = true;
}

void Terrain::copyBorders()
{
	for (auto* tile : group())
	{
		if (tile == this) continue;
		int dx, dz;
		if (!offset(*tile, dx, dz)) continue;
		const int x0 = std::max(0, dx), x1 = std::min(m_cellsX, dx + tile->m_cellsX);
		const int z0 = std::max(0, dz), z1 = std::min(m_cellsZ, dz + tile->m_cellsZ);
		for (int z = z0; z <= z1; ++z)
			for (int x = x0; x <= x1; ++x)
			{
				tile->writeHeight(x - dx, z - dz, height(x, z));
				tile->writeWeights(x - dx, z - dz, m_weights[index(x, z)]);
				tile->writeGrass(x - dx, z - dz, grassDensity(x, z));
				tile->invalidate(x - dx, z - dz, Edit::Height);
			}
	}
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

bool Terrain::setHeights(const std::vector<double>& heights)
{
	if (!m_patchSize || heights.size() != m_heights.size() ||
		!std::all_of(heights.begin(), heights.end(), validHeight)) return false;
	std::copy(heights.begin(), heights.end(), m_heights.begin());
	for (auto& p : m_patches) p.geometryDirty = true;
	copyBorders();
	return true;
}

std::vector<double> Terrain::weights() const
{
	std::vector<double> values;
	values.reserve(m_weights.size() * layerCount);
	for (const auto& sample : m_weights)
		values.insert(values.end(), sample.begin(), sample.end());
	return values;
}

bool Terrain::setWeights(const std::vector<double>& values)
{
	if (!m_patchSize || values.size() != m_weights.size() * layerCount ||
		!std::all_of(values.begin(), values.end(), [](double v) { return v >= 0. && v <= 1.; }))
		return false;
	for (size_t i = 0; i < m_weights.size(); ++i)
		std::copy_n(values.begin() + i * layerCount, layerCount, m_weights[i].begin());
	for (auto& p : m_patches) p.paintDirty = true;
	copyBorders();
	return true;
}

bool Terrain::setGrassDensities(const std::vector<double>& values)
{
	if (!m_patchSize || (values.empty() ? bool(m_grass) : values.size() != m_heights.size()) ||
		!std::all_of(values.begin(), values.end(), [](double v) { return v >= 0. && v <= 1.; }))
		return false;
	m_grassDensity.assign(values.begin(), values.end());
	for (auto& p : m_patches) p.grassDirty = true;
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
	if (slot < 0 || slot >= layerCount || !layer) return false;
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

bool Terrain::paint(float x, float z, float radius, int layer, float strength)
{
	if (layer < 0 || layer >= layerCount || !m_layers[layer] || !(strength > 0.f && strength <= 1.f)) return false;
	return brush(x, z, radius, strength, Edit::Surface, layer);
}

bool Terrain::brushEditable() const
{
	return m_patchSize && getNode() && translated(getNode()->worldMatrix());
}

std::vector<double> Terrain::raycast(const Vector3& rayOrigin, const Vector3& direction)
{
	if (!brushEditable()) return {};
	for (int i = 0; i < 3; ++i)
		if (!std::isfinite(rayOrigin.v[i]) || !std::isfinite(direction.v[i])) return {};
	const float length = std::hypot(direction.x, direction.y, direction.z);
	if (!(length > 0.f && std::isfinite(length))) return {};
	Vector3 ray{direction.x / length, direction.y / length, direction.z / length};
	float hit = 1e30f;
	for (auto* tile : group())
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
	return {rayOrigin.x + ray.x * hit, rayOrigin.y + ray.y * hit, rayOrigin.z + ray.z * hit};
}

bool Terrain::brush(float x, float z, float radius, float amount, Edit edit, int layer)
{
	if (!brushEditable() ||
		!std::isfinite(x) || !std::isfinite(z) || !std::isfinite(radius) || radius <= 0.f || !validHeight(amount)) return false;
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
					if (edit == Edit::Height) tile->invalidate(sx, sz, Edit::Height);
					continue;
				}
				const float weight = float(1.0 - distance / radius) * amount;
				if (edit == Edit::Height)
				{
					const float value = std::clamp(tile->height(sx, sz) + weight, -1e6f, 1e6f);
					tile->writeHeight(sx, sz, value);
				}
				else if (edit == Edit::Surface)
				{
					Weights weights = tile->m_weights[tile->index(sx, sz)];
					for (float& entry : weights) entry *= 1.f - weight;
					weights[layer] += weight;
					tile->writeWeights(sx, sz, weights);
				}
				else
					tile->writeGrass(sx, sz, std::clamp(tile->grassDensity(sx, sz) + weight, 0.f, 1.f));
				changed = true;
			}
	}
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
	p.grassDirty = true;
	p.geometryDirty = false;
}

bool Terrain::bake(SDL_GPUDevice* device, Patch& p, int x, int z)
{
	const int side = m_patchSize * 2 + 1;
	const int baseX = x * m_patchSize, baseZ = z * m_patchSize;
	const Vector3 translation = origin();
	std::vector<uint8_t> pixels(size_t(side) * side * 4, 255);
	for (int row = 0; row < side; ++row)
		for (int column = 0; column < side; ++column)
		{
			const int sx = baseX + column / 2, sz = baseZ + row / 2;
			const int nx = sx + (column % 2), nz = sz + (row % 2);
			const float worldX = translation.x + (baseX + column * 0.5f) * m_spacing;
			const float worldZ = translation.z + (baseZ + row * 0.5f) * m_spacing;
			Vector3 rgb(0, 0, 0);
			const auto& a = m_weights[index(sx, sz)];
			const auto& b = m_weights[index(nx, sz)];
			const auto& c = m_weights[index(sx, nz)];
			const auto& d = m_weights[index(nx, nz)];
			for (int layer = 0; layer < layerCount; ++layer)
			{
				const float weight = (a[layer] + b[layer] + c[layer] + d[layer]) * 0.25f;
				if (weight <= 0.f) continue;
				const Vector3 color = m_layers[layer] ? m_layers[layer]->sample(worldX, worldZ) : Vector3(1, 1, 1);
				rgb.x += weight * color.x;
				rgb.y += weight * color.y;
				rgb.z += weight * color.z;
			}
			const size_t pixel = (size_t(row) * side + column) * 4;
			for (int channel = 0; channel < 3; ++channel)
				pixels[pixel + channel] = uint8_t(std::lround(std::clamp(rgb.v[channel], 0.f, 1.f) * 255.f));
		}
	auto texture = Texture2D::uploadRGBA(device, pixels.data(), side, side);
	if (!texture) return false;
	if (!p.material)
	{
		auto sampler = GpuSampler::linearRepeat(device);
		if (!sampler) return false;
		p.material = makeShared<Material>();
		p.material->sampler = sampler;
	}
	p.material->map = texture;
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
	const int side = m_patchSize + 1, texels = m_patchSize * 2 + 1;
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
			{(2.f * dx + 0.5f) / texels, (2.f * dz + 0.5f) / texels}, {1, 1, 1}});
		return uint32_t(id);
	};

	terrainTriangles(m_patchSize, lod, [&](Sample a, Sample b, Sample c) {
		indices.insert(indices.end(), {vertex(a.x, a.z), vertex(b.x, b.z), vertex(c.x, c.z)});
	});

	MeshVertexBufferLayout layout;
	for (auto attr : {VertexAttr::Position, VertexAttr::Normal, VertexAttr::Uv0, VertexAttr::Color}) layout.add(attr);
	static_assert(sizeof(Vertex) == 11 * sizeof(float));
	auto mesh = Mesh::create(device, layout, vertices.data(), uint32_t(vertices.size() * sizeof(Vertex)),
		indices.data(), uint32_t(indices.size() * sizeof(uint32_t)));
	if (!mesh) return {};
	mesh->setBounds(p.bounds);
	mesh->subMeshes.push_back({0, uint32_t(indices.size())});
	return mesh;
}

void Terrain::prepareRender(Scene& scene, SDL_GPUDevice* device)
{
	m_visibleGrass = 0;
	if (!m_patchSize || !getNode()) return;
	if (!m_neighbors.empty()) group();
	const Matrix world = getNode()->worldMatrix();
	const auto translation = origin();
	const bool moved = !m_hasTextureOrigin || translation.x != m_textureOrigin.x || translation.z != m_textureOrigin.z;
	bool needsBake = moved;
	m_hasTextureOrigin = true;
	m_textureOrigin = translation;
	for (int i = 0; i < layerCount; ++i)
	{
		const uint64_t revision = m_layers[i] ? m_layers[i]->m_revision : 0;
		needsBake |= m_layerRevisions[i] != revision;
		m_layerRevisions[i] = revision;
	}
	if (needsBake)
		for (auto& p : m_patches) p.paintDirty = true;
	if (m_grass && (moved || m_grassRevision != m_grass->m_revision))
	{
		m_grassRevision = m_grass->m_revision;
		for (auto& p : m_patches) p.grassDirty = true;
	}

	for (int z = 0; z < m_rows; ++z)
		for (int x = 0; x < m_columns; ++x)
		{
			auto& p = *patch(x, z);
			if (p.geometryDirty) patchBounds(p, x, z);
			const AABB bounds = p.bounds.transform(world);
			if (scene.sees(bounds) && (!p.paintDirty || bake(device, p, x, z)))
			{
				const auto eye = scene.Eye(), min = bounds.min(), max = bounds.max();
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
							p.node->createComponent<StaticMeshRenderer>()->setMaterial(0, p.material.get());
							getNode()->addChild(p.node.get());
						}
						p.node->getComponent<StaticMeshRenderer>()->setMesh(p.meshes[lod].get());
						p.lod = lod;
					}
				}
			}
			if (m_grass || p.grassNode) prepareGrass(scene, device, p, x, z, world);
			if (p.node) p.node->setLayer(getNode()->layer());
			if (p.grassNode) p.grassNode->setLayer(getNode()->layer());
		}
}
