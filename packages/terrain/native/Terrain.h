#pragma once

#include "Component.h"
#include "Mesh.h"
#include "Material.h"
#include "Node.h"
#include <array>
#include <string>
#include <vector>
#include "Terrain.generated.h"

VibeClass()
class TerrainLayer : public RefCounted
{
	GENERATED_BODY()
public:
	// An empty texture path uses a solid tint. Repeat is measured in world units.
	VibeFunction()
	bool configure(const Color& tint, std::string texture = "", float repeat = 8.f);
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
class TerrainGrass : public RefCounted
{
	GENERATED_BODY()
public:
	// Density is clumps per square local unit. A layer of -1 accepts all surfaces.
	VibeFunction()
	bool configure(const Color& tint, float density, float minHeight, float maxHeight,
		float drawDistance, int seed = 0, int terrainLayer = -1);
	VibeFunction()
	Color tint() const { return m_tint; }
	VibeFunction()
	std::vector<double> parameters() const
	{
		return {m_density, m_minHeight, m_maxHeight, m_drawDistance, double(m_seed), double(m_layer)};
	}

private:
	friend class Terrain;
	Color m_tint{0.35f, 0.65f, 0.22f};
	float m_density = 1.f, m_minHeight = 0.25f, m_maxHeight = 0.65f, m_drawDistance = 70.f;
	int m_seed = 0, m_layer = -1;
	uint64_t m_revision = 0;
};

VibeClass()
class Terrain : public Component
{
	GENERATED_BODY()
public:
	// Dimensions count cells. Height and layer arrays include the last row and column.
	VibeFunction()
	bool configure(int cellsX, int cellsZ, float spacing = 1.f, int patchSize = 32);
	VibeFunction()
	bool setLod(int levels, float distance);
	VibeFunction()
	bool setHeights(const std::vector<double>& heights);
	VibeFunction()
	bool setHeight(int x, int z, float height);
	VibeFunction()
	float height(int x, int z) const;
	VibeFunction()
	int cellsX() const { return m_cellsX; }
	VibeFunction()
	int cellsZ() const { return m_cellsZ; }
	VibeFunction()
	float spacing() const { return m_spacing; }
	VibeFunction()
	int patchSize() const { return m_patchSize; }
	VibeFunction()
	int lodLevels() const { return m_lodLevels; }
	VibeFunction()
	float lodDistance() const { return m_lodDistance; }
	VibeFunction()
	TerrainLayer* layer(int index) const { return index >= 0 && index < layerCount ? m_layers[index].get() : nullptr; }
	VibeFunction()
	TerrainGrass* grass() const { return m_grass.get(); }
	VibeFunction()
	std::vector<double> heights() const { return {m_heights.begin(), m_heights.end()}; }
	VibeFunction()
	std::vector<double> weights() const;
	VibeFunction()
	std::vector<double> grassDensities() const { return {m_grassDensity.begin(), m_grassDensity.end()}; }
	VibeFunction()
	bool setWeights(const std::vector<double>& values);
	VibeFunction()
	bool setGrassDensities(const std::vector<double>& values);
	VibeFunction()
	int neighborCount() const { return int(m_neighbors.size()); }
	VibeFunction()
	Node* neighborNode(int index) const;
	VibeFunction()
	bool brushEditable() const;
	// The closest hit on this terrain or a connected tile, as world XYZ. Empty on a miss.
	VibeFunction()
	std::vector<double> raycast(const Vector3& rayOrigin, const Vector3& direction);
	VibeFunction()
	bool setLayer(int index, TerrainLayer* layer);
	VibeFunction()
	float layerWeight(int x, int z, int layer) const;

	// Linked tiles have equal spacing and meet along a complete world-space edge.
	VibeFunction()
	bool connect(Terrain* other);
	VibeFunction()
	void disconnect(Terrain* other);
	VibeFunction()
	bool sculpt(float worldX, float worldZ, float radius, float delta);
	VibeFunction()
	bool paint(float worldX, float worldZ, float radius, int layer, float strength);
	// A connected group shares the grass settings and applies brushes across tile edges.
	VibeFunction()
	bool setGrass(TerrainGrass* settings = nullptr);
	VibeFunction()
	bool fillGrass(float density);
	VibeFunction()
	bool paintGrass(float worldX, float worldZ, float radius, float delta);
	VibeFunction()
	float grassDensity(int x, int z) const;
	VibeFunction()
	int visibleGrassCount() const { return m_visibleGrass; }

	VibeFunction()
	int patchCount() const { return int(m_patches.size()); }
	VibeFunction()
	int patchLod(int x, int z) const;

protected:
	void onNodeSet(Node* node) override;
	void onSceneSet(Scene* scene) override;

private:
	friend class Scene;
	static constexpr int layerCount = 4;
	enum class Edit { Height, Surface, Grass };
	using Weights = std::array<float, layerCount>;
	struct Patch {
		SharedPtr<Node> node;
		SharedPtr<Material> material;
		std::vector<SharedPtr<Mesh>> meshes;
		AABB bounds;
		bool geometryDirty = true;
		bool paintDirty = true;
		int lod = -1;
		SharedPtr<Node> grassNode;
		bool grassDirty = true;
		int grassLod = -1, grassTerrainLod = -1, grassCount = 0;
	};

	void prepareRender(Scene& scene, SDL_GPUDevice* device) override;
	void clearPatches();
	void invalidate(int x, int z, Edit edit);
	void writeHeight(int x, int z, float value);
	void writeWeights(int x, int z, const Weights& value);
	void writeGrass(int x, int z, float density);
	void copyBorders();
	bool validSample(int x, int z) const;
	size_t index(int x, int z) const;
	Patch* patch(int x, int z);
	std::vector<Terrain*> group();
	bool offset(const Terrain& other, int& x, int& z) const;
	bool adjacent(const Terrain& other) const;
	float readNeighbor(int x, int z, float fallback);
	Vector3 origin() const;
	bool brush(float x, float z, float radius, float amount, Edit edit, int layer = 0);
	void patchBounds(Patch& patch, int x, int z);
	bool bake(SDL_GPUDevice* device, Patch& patch, int x, int z);
	SharedPtr<Mesh> buildMesh(SDL_GPUDevice* device, const Patch& patch, int x, int z, int lod);
	void prepareGrass(Scene& scene, SDL_GPUDevice* device, Patch& patch, int x, int z, const Matrix& world);
	bool rebuildGrass(SDL_GPUDevice* device, Patch& patch, int x, int z, int lod);
	float renderedHeight(float x, float z, int patchX, int patchZ, int lod) const;

	int m_cellsX = 0, m_cellsZ = 0, m_patchSize = 0;
	int m_columns = 0, m_rows = 0, m_lodLevels = 1;
	float m_spacing = 1.f, m_lodDistance = 1.f;
	Scene* m_registeredScene = nullptr;
	std::vector<float> m_heights;
	std::vector<Weights> m_weights;
	std::vector<float> m_grassDensity;
	SharedPtr<TerrainGrass> m_grass;
	SharedPtr<Material> m_grassMaterial;
	uint64_t m_grassRevision = 0;
	int m_visibleGrass = 0;
	std::array<SharedPtr<TerrainLayer>, layerCount> m_layers;
	std::array<uint64_t, layerCount> m_layerRevisions{};
	Vector3 m_textureOrigin;
	bool m_hasTextureOrigin = false;
	std::vector<Patch> m_patches;
	std::vector<WeakPtr<Terrain>> m_neighbors;
};
