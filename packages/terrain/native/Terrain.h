#pragma once

#include "Component.h"
#include "NumericArray.h"
#include "TerrainData.h"
#include "Mesh.h"
#include "Material.h"
#include "Node.h"
#include <array>
#include <span>
#include <string>
#include <vector>
#include "Terrain.generated.h"

NB3DClass()
class Terrain : public Component
{
	GENERATED_BODY()
public:
	// Dimensions count cells. Height and layer arrays include the last row and column.
	NB3DFunction()
	void clearData();
	NB3DFunction()
	bool setData(TerrainData* data);
	NB3DFunction()
	SharedPtr<TerrainData> snapshotData() const;
	NB3DFunction()
	bool configure(int cellsX, int cellsZ, float spacing = 1.f, int patchSize = 32);
	NB3DFunction()
	bool setLod(int levels, float distance);
	NB3DFunction()
	bool setHeights(const Float32Array& heights);
	NB3DFunction()
	bool setHeight(int x, int z, float height);
	NB3DFunction()
	float height(int x, int z) const;
	NB3DFunction()
	int cellsX() const { return m_cellsX; }
	NB3DFunction()
	int cellsZ() const { return m_cellsZ; }
	NB3DFunction()
	float spacing() const { return m_spacing; }
	NB3DFunction()
	int patchSize() const { return m_patchSize; }
	NB3DFunction()
	int lodLevels() const { return m_lodLevels; }
	NB3DFunction()
	float lodDistance() const { return m_lodDistance; }
	NB3DFunction()
	TerrainLayer* layer(int index) const { return index >= 0 && index < layerCount ? m_layers[index].get() : nullptr; }

	NB3DFunction()
	Float32Array heights() const;
	NB3DFunction()
	Float32Array weights() const;
	NB3DFunction()
	bool setWeights(const Float32Array& values);
	NB3DFunction()
	int neighborCount() const { return int(m_neighbors.size()); }
	NB3DFunction()
	Node* neighborNode(int index) const;
	NB3DFunction()
	bool brushEditable() const;
	// The closest hit on this terrain and optionally its connected tiles, as world XYZ. Empty on a miss.
	NB3DFunction()
	Float32Array raycast(const Vector3& rayOrigin, const Vector3& direction, bool includeNeighbors = true);
	NB3DFunction()
	bool setLayer(int index, TerrainLayer* layer = nullptr);
	NB3DFunction()
	float layerWeight(int x, int z, int layer) const;
	// Full-resolution world height followed by four interpolated layer weights.
	NB3DFunction()
	Float32Array sampleSurface(float worldX, float worldZ) const;

	// Linked tiles have equal spacing and meet along a complete world-space edge.
	NB3DFunction()
	bool connect(Terrain* other);
	NB3DFunction()
	bool initializeNeighbor(Terrain* source);
	NB3DFunction()
	void fillFromNeighbors(bool mirror);
	NB3DFunction()
	void disconnect(Terrain* other);
	NB3DFunction()
	bool sculpt(float worldX, float worldZ, float radius, float delta);
	NB3DFunction()
	bool smooth(float worldX, float worldZ, float radius, float strength);
	NB3DFunction()
	bool flatten(float worldX, float worldZ, float radius, float strength, float height);
	NB3DFunction()
	bool paint(float worldX, float worldZ, float radius, int layer, float strength);
	NB3DFunction()
	bool bindPrefab(int slot, Node* prefab);
	// Packed world X, Z and uniform scale triples, independent of render visibility.
	NB3DFunction()
	Float32Array nearbyTrees(float worldX, float worldZ, float radius) const;
	NB3DFunction()
	bool paintVegetation(int slot, float worldX, float worldZ, float radius, float strength);

	NB3DFunction()
	int patchCount() const { return int(m_patches.size()); }
	NB3DFunction()
	int patchLod(int x, int z) const;

	// Borrowed row-major samples, valid until the terrain data is replaced.
	std::span<const float> getHeightSamples() const
	{
		return m_data ? std::span<const float>(m_data->m_heights) : std::span<const float>{};
	}
	// Placed prefabs are independent of the camera and the lifetime of render nodes.
	const auto& getPrototypes() const { return m_prototypes; }
	const auto& getPlacements(size_t index) const { return m_data->m_plants[index]; }
	Matrix getPlacementTransform(size_t patch, size_t instance, int lod) const;
	uint64_t getCollisionRevision() const { return m_heightRevision + m_placementRevision; }
	uint64_t getPlacementRevision(size_t index) const { return m_patches[index].placementRevision; }
	uint64_t patchRevision(size_t index) const { return m_patches[index].heightRevision; }

protected:
	void onNodeSet(Node* node) override;
	void onSceneSet(Scene* scene) override;

private:
	friend class Scene;
	uint64_t m_heightRevision{}, m_placementRevision{};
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
		uint64_t heightRevision{}, placementRevision{};
		bool geometryDirty = true;
		bool paintDirty = true;
		int lod = -1;
	};

	std::vector<SharedPtr<Node>> m_prototypes;
	void preparePlants(Patch& patch, int x, int z);
	void prepareRender(RenderView& scene, SDL_GPUDevice* device) override;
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
