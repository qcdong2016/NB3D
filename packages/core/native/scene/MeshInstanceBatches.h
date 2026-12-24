#pragma once

#include "GpuObjects.h"
#include "math_types.hpp"
#include "RenderList.h"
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
	void prepare(RenderView& view, SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd, std::span<const RenderItem> visible);
	void draw(RenderView& view, SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, std::span<const RenderItem> visible);
	const MeshInstanceStats& stats() const { return m_stats; }

private:
	struct Instance
	{
		Vector4 x, y, z, metadata;
	};
	static_assert(sizeof(Instance) == 64);

	struct Batch
	{
		size_t first;
		size_t last;
		uint32_t count = 1;
		uint32_t offset = 0;
	};

	std::vector<Instance> m_data, m_uploaded;
	std::vector<Batch> m_batches;
	struct Item
	{
		RenderItem surface;
		StaticMeshRenderer* renderer;
		size_t group;
		size_t next;
	};
	std::vector<Item> m_items;
	SharedPtr<GpuBuffer> m_gpu;
	SharedPtr<GpuTransferBuffer> m_transfer;
	MeshInstanceStats m_stats;
	bool m_ready = false;
};
