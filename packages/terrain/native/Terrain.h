#pragma once

#include "Component.h"
#include "TerrainData.h"
#include "Mesh.h"
#include "Material.h"
#include "Node.h"
#include <array>
#include <string>
#include <vector>
#include "Terrain.generated.h"

VibeClass()
class Terrain : public Component
{
	GENERATED_BODY()
public:
	// Dimensions count cells. Height and layer arrays include the last row and column.
	VibeFunction()
	void clearData();
	VibeFunction()
	bool setData(TerrainData* data);
	VibeFunction()
	SharedPtr<TerrainData> snapshotData() const;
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
	std::vector<double> heights() const { return m_data ? std::vector<double>(m_data->m_heights.begin(), m_data->m_heights.end()) : std::vector<double>{}; }
	VibeFunction()
	std::vector<double> weights() const;
	VibeFunction()
	bool setWeights(const std::vector<double>& values);
	VibeFunction()
	int neighborCount() const { return int(m_neighbors.size()); }
	VibeFunction()
	Node* neighborNode(int index) const;
	VibeFunction()
	bool brushEditable() const;
	// The closest hit on this terrain and optionally its connected tiles, as world XYZ. Empty on a miss.
	VibeFunction()
	std::vector<double> raycast(const Vector3& rayOrigin, const Vector3& direction, bool includeNeighbors = true);
	VibeFunction()
	bool setLayer(int index, TerrainLayer* layer = nullptr);
	VibeFunction()
	float layerWeight(int x, int z, int layer) const;
	// Full-resolution world height followed by four interpolated layer weights.
	VibeFunction()
	std::vector<double> sampleSurface(float worldX, float worldZ) const;

	// Linked tiles have equal spacing and meet along a complete world-space edge.
	VibeFunction()
	bool connect(Terrain* other);
	VibeFunction()
	bool initializeNeighbor(Terrain* source);
	VibeFunction()
	void fillFromNeighbors(bool mirror);
	VibeFunction()
	void disconnect(Terrain* other);
	VibeFunction()
	bool sculpt(float worldX, float worldZ, float radius, float delta);
	VibeFunction()
	bool smooth(float worldX, float worldZ, float radius, float strength);
	VibeFunction()
	bool flatten(float worldX, float worldZ, float radius, float strength, float height);
	VibeFunction()
	bool paint(float worldX, float worldZ, float radius, int layer, float strength);
	VibeFunction()
	bool bindPrefab(int slot, Node* prefab);
	// Packed world X, Z and uniform scale triples, independent of render visibility.
	VibeFunction()
	std::vector<double> nearbyTrees(float worldX, float worldZ, float radius) const;
	VibeFunction()
	bool paintVegetation(int slot, float worldX, float worldZ, float radius, float strength);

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
	enum class Edit { Height, Surface, Smooth, Flatten };
	using Weights = TerrainData::Weights;
	using Plant = TerrainData::Plant;
	struct Patch {
		std::vector<SharedPtr<Node>> plantNodes;
		int plantLod = -1;
		int plantLayer = -1;
		SharedPtr<Node> node;
		SharedPtr<Material> material;
		std::vector<SharedPtr<Mesh>> meshes;
		AABB bounds;
		bool geometryDirty = true;
		bool paintDirty = true;
		int lod = -1;
	};

	std::vector<SharedPtr<Node>> m_prototypes;
	void preparePlants(Patch& patch, int x, int z);
	void prepareRender(Scene& scene, SDL_GPUDevice* device) override;
	void clearPatches();
	void invalidate(int x, int z, Edit edit);
	void writeHeight(int x, int z, float value);
	void writeWeights(int x, int z, const Weights& value);
	void copyBorderTo(Terrain& target);
	void copyBorders();
	bool validSample(int x, int z) const;
	size_t index(int x, int z) const;
	Patch* patch(int x, int z);
	std::vector<Terrain*> group();
	bool offset(const Terrain& other, int& x, int& z) const;
	bool adjacent(const Terrain& other) const;
	float readNeighbor(int x, int z, float fallback);
	Vector3 origin() const;
	bool brush(float x, float z, float radius, float amount, Edit edit, int layer = 0, float target = 0.f);
	void patchBounds(Patch& patch, int x, int z);
	bool bake(SDL_GPUDevice* device, Patch& patch, int x, int z);
	SharedPtr<Mesh> buildMesh(SDL_GPUDevice* device, const Patch& patch, int x, int z, int lod);
	float renderedHeight(float x, float z, int patchX, int patchZ, int lod) const;

	int m_cellsX = 0, m_cellsZ = 0, m_patchSize = 0;
	int m_columns = 0, m_rows = 0, m_lodLevels = 1;
	float m_spacing = 1.f, m_lodDistance = 1.f;
	Scene* m_registeredScene = nullptr;
	SharedPtr<TerrainData> m_data;
	std::array<SharedPtr<TerrainLayer>, layerCount> m_layers;
	std::array<uint64_t, layerCount> m_layerRevisions{};
	std::vector<Patch> m_patches;
	std::vector<WeakPtr<Terrain>> m_neighbors;
};
