#pragma once

#include "Texture2D.h"
#include "math_types.hpp"
#include <array>
#include <vector>
#include "TerrainData.generated.h"

NB3DClass()
class TerrainLayer : public Resource
{
	GENERATED_BODY()
public:
	TerrainLayer() : Resource({}) {}
	NB3DFunction()
	bool load(const std::string& path) override;
	NB3DFunction()
	bool save(const std::string& path);
	NB3DFunction()
	bool configure(const Color& tint, std::string texture, float repeat);
	NB3DFunction()
	bool resolveTexture(const std::string& artifact);
	NB3DFunction()
	Color tint() const { return m_tint; }
	NB3DFunction()
	std::string texture() const { return m_texture; }
	NB3DFunction()
	float repeat() const { return m_repeat; }

private:
	friend class Terrain;
	Color m_tint{1, 1, 1};
	float m_repeat = 8.f;
	std::string m_texture;
	uint64_t m_revision = 0;
	SharedPtr<Texture2D> m_map;
};

NB3DClass()
class TerrainData : public Resource
{
	GENERATED_BODY()
public:
	TerrainData();
	NB3DFunction()
	bool load(const std::string& path) override;
	NB3DFunction()
	bool save(const std::string& path);
	NB3DFunction()
	SharedPtr<TerrainData> clone() const;
	NB3DFunction()
	bool resize(int x, int z, float spacing, int patchSize);
	NB3DFunction()
	bool empty() const;
	NB3DFunction()
	int cellsX() const { return m_x; }
	NB3DFunction()
	int cellsZ() const { return m_z; }
	NB3DFunction()
	int patchSize() const { return m_patch; }
	NB3DFunction()
	float spacing() const { return m_spacing; }
	NB3DFunction()
	std::string layerReference(int slot) const;
	NB3DFunction()
	bool setLayerReference(int slot, const std::string& reference);
	NB3DFunction()
	int prototypeCount() const { return int(m_prototypes.size()); }
	NB3DFunction()
	std::string prototypeKind(int slot) const;
	NB3DFunction()
	std::string prefabReference(int slot) const;
	NB3DFunction()
	float separation(int slot) const;
	NB3DFunction()
	float minScale(int slot) const;
	NB3DFunction()
	float maxScale(int slot) const;
	NB3DFunction()
	int findPrototype(const std::string& kind, std::string prefab = "") const;
	NB3DFunction()
	bool addPrototype(const std::string& kind, const std::string& prefab);
	NB3DFunction()
	bool editPrototype(int slot, const std::string& prefab, float separation, float minScale, float maxScale);
	NB3DFunction()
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
		bool operator==(const Plant&) const = default;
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
