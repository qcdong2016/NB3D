#pragma once

#include "GpuObjects.h"
#include "math_types.hpp"
#include <array>
#include <span>
#include <vector>

class Drawable;
class Scene;
class StaticMeshRenderer;

struct MeshInstanceStats
{
	uint32_t batches = 0;
	uint32_t instances = 0;
	uint32_t draws = 0;
	uint32_t unbatchedDraws = 0;
};

class MeshInstanceBatches
{
public:
	void prepare(Scene& scene, SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd, std::span<Drawable* const> visible);
	void draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, std::span<Drawable* const> visible);
	const MeshInstanceStats& stats() const { return m_stats; }

private:
	// Matrix requires 32-byte alignment on AVX builds and 16 bytes elsewhere.
	struct Instance
	{
		Matrix world;
		Matrix normal;
		std::array<float, 64> lights;
	};
	static_assert(sizeof(Instance) == 384);

	struct Batch
	{
		size_t first;
		size_t last;
		uint32_t count = 1;
		uint32_t offset = 0;
	};

	std::vector<Instance> m_data;
	std::vector<Batch> m_batches;
	struct Item
	{
		Drawable* drawable;
		StaticMeshRenderer* renderer;
		size_t group;
		size_t next;
		bool secondary;
	};
	std::vector<Item> m_items;
	SharedPtr<GpuBuffer> m_gpu;
	SharedPtr<GpuTransferBuffer> m_transfer;
	MeshInstanceStats m_stats;
	bool m_ready = false;
};
