#include "MeshInstanceBatches.h"
#include "StaticMeshRenderer.h"
#include "Scene.h"
#include "Renderer.h"
#include "RenderStats.h"
#include <algorithm>
#include <cstring>
#include <limits>
#include <unordered_map>
#include <tracy/Tracy.hpp>

namespace {
struct InstanceKey
{
	Mesh* mesh;
	const Material* material;
	int slot;
	bool fading;
	int layer;
	bool receive;
	bool twoSided;
	bool operator==(const InstanceKey&) const = default;
};

struct InstanceHash
{
	size_t operator()(const InstanceKey& key) const
	{
		return std::hash<Mesh*>{}(key.mesh) ^ (std::hash<const Material*>{}(key.material) << 1) ^ size_t(key.fading) ^ (size_t(key.slot) << 4);
	}
};

constexpr size_t noIndex = std::numeric_limits<size_t>::max();
}

void MeshInstanceBatches::prepare(RenderView& view, SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd,
	std::span<const RenderItem> visible)
{
	ZoneScopedN("Build mesh instance batches");
	m_ready = false;
	m_stats = {};
	const auto* pipeline = &PipelineCache::get();
	if (!pipeline->ready()) return;

	m_data.clear();
	m_batches.clear();
	m_items.clear();
	m_items.reserve(visible.size());
	std::unordered_map<InstanceKey, size_t, InstanceHash> groups;
	for (size_t i = 0; i < visible.size(); ++i)
	{
		const auto& surface = visible[i];
		auto* mesh = dynamic_cast<StaticMeshRenderer*>(surface.drawable);
		if (!mesh || !mesh->canInstance(surface))
		{
			groups.clear();
			m_items.push_back({surface, nullptr, noIndex, noIndex});
			continue;
		}
		if (i && surface.drawable->Order() != visible[i - 1].drawable->Order()) groups.clear();
		const InstanceKey key{surface.mesh, surface.material, surface.slot, mesh->m_lodCoverage < 1.f,
			mesh->getNode()->layer(), mesh->receiveShadows, mesh->getShadowCastingMode() == ShadowCastingMode::TwoSided};
		auto [group, inserted] = groups.try_emplace(key, m_batches.size());
		m_items.push_back({surface, mesh, group->second, noIndex});
		if (inserted) m_batches.push_back({i, i});
		else
		{
			auto& batch = m_batches[group->second];
			m_items[batch.last].next = i;
			batch.last = i;
			++batch.count;
		}
	}

	if (m_items.size() > UINT32_MAX / sizeof(Instance)) return;
	for (auto& batch : m_batches)
	{
		if (batch.count < 2) continue;
		batch.offset = uint32_t(m_data.size());
		for (size_t i = batch.first; i != noIndex; i = m_items[i].next)
		{
			const auto& item = m_items[i];
			auto* node = item.renderer->getNode();
			const Matrix w = node->worldMatrix();
			float fade = item.renderer->m_lodCoverage;
			m_data.push_back({{w._11, w._21, w._31, w._41}, {w._12, w._22, w._32, w._42},
				{w._13, w._23, w._33, w._43}, {item.surface.secondary ? -fade : fade,
				view.picking() ? view.pickId(node) : 0.f, 0, 0}});
		}
	}
	if (m_data.empty()) return;

	const uint32_t bytes = uint32_t(m_data.size() * sizeof(Instance));
	if (m_gpu && m_gpu->Device() == device && m_uploaded.size() == m_data.size() &&
		!memcmp(m_data.data(), m_uploaded.data(), bytes))
	{
		m_ready = true;
		return;
	}
	m_uploaded.clear();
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
	RenderStats::recording.instanceBytes += bytes;
	m_uploaded.swap(m_data);
	m_ready = true;
}

void MeshInstanceBatches::draw(RenderView& view, SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj,
	std::span<const RenderItem> visible)
{
	if (!m_ready)
	{
		for (const auto& item : visible)
			item.drawable->draw(view, cmd, pass, viewProj, RenderPassKind::Opaque, item);
		return;
	}
	for (size_t i = 0; i < m_items.size(); ++i)
	{
		const auto& item = m_items[i];
		if (!item.renderer)
		{
			item.surface.drawable->draw(view, cmd, pass, viewProj, RenderPassKind::Opaque, item.surface);
			continue;
		}
		const auto& batch = m_batches[item.group];
		if (batch.first != i) continue;
		if (batch.count > 1)
		{
			const uint32_t draws = item.renderer->drawMesh(view, cmd, pass, viewProj, RenderPassKind::Opaque,
				item.surface, m_gpu->handle(), batch.offset, batch.count);
			if (draws)
			{
				if (view.phase == MeshPass::DepthNormal) continue;
				++m_stats.batches;
				m_stats.instances += batch.count;
				m_stats.draws += draws;
				m_stats.unbatchedDraws += draws * batch.count;
				continue;
			}
		}
		// Draw only this batch's geometry. Its partner may already be instanced.
		for (size_t index = i; index != noIndex; index = m_items[index].next)
		{
			const auto& single = m_items[index];
			single.renderer->drawMesh(view, cmd, pass, viewProj, RenderPassKind::Opaque, single.surface);
		}
	}
	TracyPlot("Static mesh instances", int64_t(m_stats.instances));
	TracyPlot("Instanced mesh draws", int64_t(m_stats.draws));
	TracyPlot("Equivalent unbatched mesh draws", int64_t(m_stats.unbatchedDraws));
}
