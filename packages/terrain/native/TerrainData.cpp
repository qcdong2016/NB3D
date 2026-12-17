#include "TerrainData.h"
#include "Filesystem.h"
#include "json.hpp"
#include <SDL3_image/SDL_image.h>
#include <algorithm>
#include <bit>
#include <cmath>
#include <cstring>

namespace {
using Json = nlohmann::json;

bool writeAsset(const std::string& path, const Json& value)
{
	const auto temporary = path + ".tmp-" + Filesystem::randomToken();
	if (Filesystem::writeText(temporary, value.dump() + "\n") && Filesystem::rename(temporary, path)) return true;
	Filesystem::remove(temporary);
	return false;
}

std::string reference(const Json& value)
{
	return value.is_null() ? "" : value.get<std::string>();
}

Json optionalReference(const std::string& value)
{
	return value.empty() ? Json(nullptr) : Json(value);
}

int dimension(const Json& value)
{
	const double n = value.get<double>();
	return n >= 4 && n <= 1024 && std::floor(n) == n ? int(n) : 0;
}
}

bool TerrainLayer::configure(const Color& tint, std::string texture, float repeat)
{
	for (float c : {tint.r, tint.g, tint.b, tint.a})
		if (!(c >= 0.f && c <= 1.f)) return false;
	if (!(repeat >= 0.001f && repeat <= 10000.f)) return false;
	m_tint = tint;
	m_repeat = repeat;
	m_texture = std::move(texture);
	m_pixels.clear();
	++m_revision;
	return true;
}

bool TerrainLayer::load(const std::string& path)
{
	try
	{
		const auto data = Json::parse(Filesystem::readText(path));
		const auto& tint = data.at("tint");
		if (data.at("version") != 1 || !tint.is_array() || tint.size() != 4 ||
			!std::ranges::all_of(tint, [](const Json& v) { return v.is_number(); })) return false;
		const auto rgba = tint.get<std::array<float, 4>>();
		if (!configure({rgba[0], rgba[1], rgba[2], rgba[3]}, reference(data.at("texture")), data.at("repeat").get<float>()))
			return false;
		path_ = path;
		return true;
	}
	catch (const Json::exception&) { return false; }
}

bool TerrainLayer::save(const std::string& path)
{
	if (!writeAsset(path, {{"version", 1}, {"texture", optionalReference(m_texture)}, {"repeat", m_repeat},
		{"tint", {m_tint.r, m_tint.g, m_tint.b, m_tint.a}}})) return false;
	path_ = path;
	return true;
}

bool TerrainLayer::resolveTexture(const std::string& texture)
{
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

TerrainData::TerrainData() : Resource({})
{
	resize(64, 64, 1.f, 16);
}

bool TerrainData::empty() const
{
	return std::ranges::all_of(m_heights, [](float v) { return v == 0; }) &&
		std::ranges::all_of(m_weights, [](const Weights& w) { return w == Weights{1, 0, 0, 0}; }) &&
		std::ranges::all_of(m_plants, [](const auto& patch) { return patch.empty(); });
}

bool TerrainData::resize(int x, int z, float spacing, int patchSize)
{
	if (x < 4 || z < 4 || x > 1024 || z > 1024 || patchSize < 4 || patchSize > 64 ||
		!std::has_single_bit(unsigned(patchSize)) || x % patchSize || z % patchSize ||
		!(spacing >= 0.001f && spacing <= 10000.f) || !empty()) return false;
	m_x = x;
	m_z = z;
	m_patch = patchSize;
	m_spacing = spacing;
	m_heights.assign(size_t(x + 1) * (z + 1), 0.f);
	m_weights.assign(m_heights.size(), {1, 0, 0, 0});
	m_plants.resize(size_t(x / patchSize) * (z / patchSize));
	return true;
}

SharedPtr<TerrainData> TerrainData::clone() const
{
	auto copy = makeShared<TerrainData>();
	copy->path_ = path_;
	copy->m_x = m_x;
	copy->m_z = m_z;
	copy->m_patch = m_patch;
	copy->m_spacing = m_spacing;
	copy->m_layers = m_layers;
	copy->m_heights = m_heights;
	copy->m_weights = m_weights;
	copy->m_prototypes = m_prototypes;
	copy->m_plants = m_plants;
	return copy;
}

std::string TerrainData::layerReference(int slot) const
{
	return slot >= 0 && slot < int(m_layers.size()) ? m_layers[slot] : "";
}

bool TerrainData::setLayerReference(int slot, const std::string& value)
{
	if (slot < 0 || slot >= int(m_layers.size())) return false;
	m_layers[slot] = value;
	return true;
}

std::string TerrainData::prototypeKind(int slot) const { return valid(slot) ? m_prototypes[slot].kind : ""; }
std::string TerrainData::prefabReference(int slot) const { return valid(slot) ? m_prototypes[slot].prefab : ""; }
float TerrainData::separation(int slot) const { return valid(slot) ? m_prototypes[slot].separation : 0; }
float TerrainData::minScale(int slot) const { return valid(slot) ? m_prototypes[slot].minScale : 0; }
float TerrainData::maxScale(int slot) const { return valid(slot) ? m_prototypes[slot].maxScale : 0; }

int TerrainData::findPrototype(const std::string& kind, std::string prefab) const
{
	for (int i = 0; i < prototypeCount(); ++i)
		if (m_prototypes[i].kind == kind && (prefab.empty() || prefab == m_prototypes[i].prefab)) return i;
	return -1;
}

bool TerrainData::addPrototype(const std::string& kind, const std::string& prefab)
{
	if (prototypeCount() >= 64 || (kind != "grass" && kind != "tree") || prefab.empty()) return false;
	m_prototypes.push_back({kind, prefab, kind == "grass" ? 0.6f : 4.f, 0.8f, 1.2f});
	return true;
}

bool TerrainData::editPrototype(int slot, const std::string& prefab, float separation, float minScale, float maxScale)
{
	if (!valid(slot) || prefab.empty() || !(separation >= 0.1f && separation <= 100.f &&
		minScale >= 0.01f && minScale <= maxScale && maxScale <= 100.f)) return false;
	m_prototypes[slot] = {m_prototypes[slot].kind, prefab, separation, minScale, maxScale};
	return true;
}

bool TerrainData::removePrototype(int slot)
{
	if (!valid(slot)) return false;
	m_prototypes.erase(m_prototypes.begin() + slot);
	for (auto& patch : m_plants)
	{
		std::erase_if(patch, [slot](const Plant& p) { return p.slot == slot; });
		for (auto& plant : patch) if (plant.slot > slot) --plant.slot;
	}
	return true;
}

bool TerrainData::load(const std::string& path)
{
	try
	{
		const auto data = Json::parse(Filesystem::readText(path));
		const auto& cells = data.at("cells");
		const auto& layers = data.at("layers");
		const auto& prototypes = data.at("prototypes");
		if (data.at("version") != 1 || !cells.is_array() || cells.size() != 2 ||
			!layers.is_array() || layers.size() != 4 || !prototypes.is_array() || prototypes.size() > 64) return false;
		TerrainData next;
		if (!next.resize(dimension(cells[0]), dimension(cells[1]), data.at("spacing").get<float>(),
			dimension(data.at("patchSize")))) return false;
		for (int i = 0; i < 4; ++i) next.m_layers[i] = reference(layers[i]);
		if (data.contains("heights"))
		{
			const auto& heights = data.at("heights");
			if (!heights.is_array() || heights.size() != next.m_heights.size()) return false;
			for (size_t i = 0; i < heights.size(); ++i)
			{
				if (!heights[i].is_number()) return false;
				const float v = heights[i].get<float>();
				if (!(std::abs(v) <= 1e6f)) return false;
				next.m_heights[i] = v;
			}
		}
		if (data.contains("weights"))
		{
			const auto& weights = data.at("weights");
			if (!weights.is_array() || weights.size() != next.m_weights.size() * 4) return false;
			for (size_t i = 0; i < weights.size(); ++i)
			{
				if (!weights[i].is_number()) return false;
				const float w = weights[i].get<float>();
				if (!(w >= 0 && w <= 1)) return false;
				next.m_weights[i / 4][i % 4] = w;
			}
		}
		const int columns = next.m_x / next.m_patch, rows = next.m_z / next.m_patch;
		const float side = next.m_patch * next.m_spacing;
		for (const auto& item : prototypes)
		{
			const int slot = next.prototypeCount();
			const auto prefab = item.at("prefab").get<std::string>();
			if (!next.addPrototype(item.at("kind").get<std::string>(), prefab) ||
				!next.editPrototype(slot, prefab, item.at("separation").get<float>(),
					item.at("minScale").get<float>(), item.at("maxScale").get<float>())) return false;
			const auto& values = item.at("placements");
			if (!values.is_array() || values.size() % 4 ||
				!std::ranges::all_of(values, [](const Json& v) { return v.is_number(); })) return false;
			for (size_t i = 0; i < values.size(); i += 4)
			{
				const float x = values[i].get<float>(), z = values[i + 1].get<float>();
				const float yaw = values[i + 2].get<float>(), scale = values[i + 3].get<float>();
				if (!(x >= 0 && x < next.m_x * next.m_spacing && z >= 0 && z < next.m_z * next.m_spacing &&
					std::abs(yaw) <= 1e6f && scale >= 0.001f && scale <= 100)) return false;
				const int patch = std::min(rows - 1, int(z / side)) * columns + std::min(columns - 1, int(x / side));
				next.m_plants[patch].push_back({slot, x, z, yaw, scale});
			}
		}
		path_ = path;
		m_x = next.m_x;
		m_z = next.m_z;
		m_patch = next.m_patch;
		m_spacing = next.m_spacing;
		m_layers = std::move(next.m_layers);
		m_heights = std::move(next.m_heights);
		m_weights = std::move(next.m_weights);
		m_prototypes = std::move(next.m_prototypes);
		m_plants = std::move(next.m_plants);
		return true;
	}
	catch (const Json::exception&) { return false; }
}

bool TerrainData::save(const std::string& path)
{
	Json data = {{"version", 1}, {"cells", {m_x, m_z}}, {"spacing", m_spacing}, {"patchSize", m_patch}};
	for (const auto& layer : m_layers) data["layers"].push_back(optionalReference(layer));
	if (std::ranges::any_of(m_heights, [](float v) { return v != 0; })) data["heights"] = m_heights;
	if (std::ranges::any_of(m_weights, [](const Weights& w) { return w != Weights{1, 0, 0, 0}; }))
	{
		auto& weights = data["weights"] = Json::array();
		for (const auto& sample : m_weights)
			for (float w : sample) weights.push_back(w);
	}
	auto& prototypes = data["prototypes"] = Json::array();
	for (const auto& p : m_prototypes)
		prototypes.push_back({{"kind", p.kind}, {"prefab", p.prefab}, {"minScale", p.minScale},
			{"maxScale", p.maxScale}, {"separation", p.separation}, {"placements", Json::array()}});
	for (const auto& patch : m_plants)
		for (const auto& plant : patch)
		{
			auto& values = prototypes[plant.slot]["placements"];
			for (float v : {plant.x, plant.z, plant.yaw, plant.scale}) values.push_back(v);
		}
	if (!writeAsset(path, data)) return false;
	path_ = path;
	return true;
}
