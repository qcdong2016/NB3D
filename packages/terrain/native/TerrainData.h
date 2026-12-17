#pragma once

#include "Resource.h"
#include "math_types.hpp"
#include <array>
#include <vector>
#include "TerrainData.generated.h"

VibeClass()
class TerrainLayer : public Resource
{
	GENERATED_BODY()
public:
	TerrainLayer() : Resource({}) {}
	VibeFunction()
	bool load(const std::string& path) override;
	VibeFunction()
	bool save(const std::string& path);
	VibeFunction()
	bool configure(const Color& tint, std::string texture, float repeat);
	VibeFunction()
	bool resolveTexture(const std::string& artifact);
	VibeFunction()
	Color tint() const { return m_tint; }
	VibeFunction()
	std::string texture() const { return m_texture; }
	VibeFunction()
	float repeat() const { return m_repeat; }

private:
	friend class Terrain;
	Vector3 sample(float worldX, float worldZ) const;
	Color m_tint{1, 1, 1};
	float m_repeat = 8.f;
	std::string m_texture;
	int m_width = 0, m_height = 0;
	uint64_t m_revision = 0;
	std::vector<uint8_t> m_pixels;
};

VibeClass()
class TerrainData : public Resource
{
	GENERATED_BODY()
public:
	TerrainData();
	VibeFunction()
	bool load(const std::string& path) override;
	VibeFunction()
	bool save(const std::string& path);
	VibeFunction()
	SharedPtr<TerrainData> clone() const;
	VibeFunction()
	bool resize(int x, int z, float spacing, int patchSize);
	VibeFunction()
	bool empty() const;
	VibeFunction()
	int cellsX() const { return m_x; }
	VibeFunction()
	int cellsZ() const { return m_z; }
	VibeFunction()
	int patchSize() const { return m_patch; }
	VibeFunction()
	float spacing() const { return m_spacing; }
	VibeFunction()
	std::string layerReference(int slot) const;
	VibeFunction()
	bool setLayerReference(int slot, const std::string& reference);
	VibeFunction()
	int prototypeCount() const { return int(m_prototypes.size()); }
	VibeFunction()
	std::string prototypeKind(int slot) const;
	VibeFunction()
	std::string prefabReference(int slot) const;
	VibeFunction()
	float separation(int slot) const;
	VibeFunction()
	float minScale(int slot) const;
	VibeFunction()
	float maxScale(int slot) const;
	VibeFunction()
	int findPrototype(const std::string& kind, std::string prefab = "") const;
	VibeFunction()
	bool addPrototype(const std::string& kind, const std::string& prefab);
	VibeFunction()
	bool editPrototype(int slot, const std::string& prefab, float separation, float minScale, float maxScale);
	VibeFunction()
	bool removePrototype(int slot);

private:
	friend class Terrain;
	struct Prototype {
		std::string kind, prefab;
		float separation, minScale, maxScale;
	};
	struct Plant {
		int slot;
		float x, z, yaw, scale;
	};
	using Weights = std::array<float, 4>;
	bool valid(int slot) const { return slot >= 0 && slot < prototypeCount(); }
	int m_x = 0, m_z = 0, m_patch = 0;
	float m_spacing = 1.f;
	std::array<std::string, 4> m_layers;
	std::vector<float> m_heights;
	std::vector<Weights> m_weights;
	std::vector<Prototype> m_prototypes;
	std::vector<std::vector<Plant>> m_plants;
};
