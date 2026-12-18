#include "MeshInstanceBatches.h"
#include "StaticMeshRenderer.h"
#include "Scene.h"
#include "Light.h"
#include <algorithm>
#include <cstring>
#include <limits>
#include <unordered_map>
#include <tracy/Tracy.hpp>

namespace {
struct InstanceKey
{
	Mesh* mesh;
	Material* material;
	bool operator==(const InstanceKey&) const = default;
};

struct InstanceHash
{
	size_t operator()(const InstanceKey& key) const
	{
		return std::hash<Mesh*>{}(key.mesh) ^ (std::hash<Material*>{}(key.material) << 1);
	}
};

constexpr size_t noIndex = std::numeric_limits<size_t>::max();
}

void MeshInstanceBatches::prepare(Scene& scene, SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd,
	std::span<Drawable* const> visible)
{
	ZoneScopedN("Build mesh instance batches");
	m_ready = false;
	m_stats = {};
	const auto* pipeline = scene.getPipelineCache();
	if (!pipeline || !pipeline->ready(MaterialKind::Lit, false, true)) return;

	m_data.clear();
	m_batches.clear();
	m_group.assign(visible.size(), noIndex);
	m_next.assign(visible.size(), noIndex);
	std::unordered_map<InstanceKey, size_t, InstanceHash> groups;
	for (size_t i = 0; i < visible.size(); ++i)
	{
		auto* drawable = visible[i];
		if (!drawable->hasPass(RenderPassKind::Opaque)) continue;
		auto* mesh = dynamic_cast<StaticMeshRenderer*>(drawable);
		// Preserve ordering across non-batched draws and explicit order boundaries.
		if (!mesh || !mesh->canInstance())
		{
			groups.clear();
			continue;
		}
		if (i && (drawable->pass() != visible[i - 1]->pass() || drawable->Order() != visible[i - 1]->Order()))
			groups.clear();
		auto [group, inserted] = groups.try_emplace(InstanceKey{mesh->renderMesh(), mesh->material(0)}, m_batches.size());
		m_group[i] = group->second;
		if (inserted)
			m_batches.push_back({i, i});
		else
		{
			auto& batch = m_batches[group->second];
			m_next[batch.last] = i;
			batch.last = i;
			++batch.count;
		}
	}

	if (visible.size() > UINT32_MAX / sizeof(Instance)) return;
	const bool localLights = !scene.Points().empty() || !scene.Spots().empty();
	for (auto& batch : m_batches)
	{
		if (batch.count < 2) continue;
		batch.offset = uint32_t(m_data.size());
		for (size_t i = batch.first; i != noIndex; i = m_next[i])
		{
			auto& instance = m_data.emplace_back();
			instance.world = visible[i]->getNode()->worldMatrix();
			mat4 inverse;
			glm_mat4_inv(instance.world.v, inverse);
			glm_mat4_transpose_to(inverse, instance.normal.v);
			if (localLights) writeObjectLights(&scene, visible[i]->worldBounds(), instance.lights.data());
			else instance.lights.fill(0.f);
		}
	}
	if (m_data.empty()) return;

	const uint32_t bytes = uint32_t(m_data.size() * sizeof(Instance));
	if (!m_gpu || !m_transfer || m_gpu->Device() != device || m_gpu->Size() < bytes)
	{
		const uint32_t previous = m_gpu && m_gpu->Device() == device ? m_gpu->Size() : 0;
		const uint32_t capacity = std::max({bytes, 4096u, previous <= UINT32_MAX / 2 ? previous * 2 : previous});
		auto target = GpuBuffer::create(device, capacity, SDL_GPU_BUFFERUSAGE_GRAPHICS_STORAGE_READ);
		auto transfer = GpuTransferBuffer::create(device, capacity);
		if (!target || !transfer) return;
		m_gpu = std::move(target);
		m_transfer = std::move(transfer);
	}
	void* mapped = m_transfer->map(true);
	if (!mapped) return;
	memcpy(mapped, m_data.data(), bytes);
	m_transfer->unmap();
	auto* copy = SDL_BeginGPUCopyPass(cmd);
	if (!copy) return;
	const SDL_GPUTransferBufferLocation source{m_transfer->handle(), 0};
	const SDL_GPUBufferRegion destination{m_gpu->handle(), 0, bytes};
	SDL_UploadToGPUBuffer(copy, &source, &destination, true);
	SDL_EndGPUCopyPass(copy);
	m_ready = true;
}

void MeshInstanceBatches::draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj,
	std::span<Drawable* const> visible)
{
	for (size_t i = 0; i < visible.size(); ++i)
	{
		auto* drawable = visible[i];
		if (!drawable->hasPass(RenderPassKind::Opaque)) continue;
		if (m_ready && m_group[i] != noIndex)
		{
			const auto& batch = m_batches[m_group[i]];
			if (batch.count > 1)
			{
				if (batch.first != i) continue;
				auto* mesh = static_cast<StaticMeshRenderer*>(drawable);
				const uint32_t draws = mesh->drawMesh(cmd, pass, viewProj, RenderPassKind::Opaque,
					m_gpu->handle(), batch.offset, batch.count);
				if (draws)
				{
					m_stats.instances += batch.count;
					m_stats.draws += draws;
					m_stats.unbatchedDraws += draws * batch.count;
				}
				else
					for (size_t item = i; item != noIndex; item = m_next[item])
						visible[item]->draw(cmd, pass, viewProj, RenderPassKind::Opaque);
				continue;
			}
		}
		drawable->draw(cmd, pass, viewProj, RenderPassKind::Opaque);
	}
	TracyPlot("Static mesh instances", int64_t(m_stats.instances));
	TracyPlot("Instanced mesh draws", int64_t(m_stats.draws));
	TracyPlot("Equivalent unbatched mesh draws", int64_t(m_stats.unbatchedDraws));
}
