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
		return std::hash<Mesh*>{}(key.mesh) ^ (std::hash<Material*>{}(key.material) << 1) ^ size_t(key.fading);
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
	if (!pipeline || !pipeline->ready()) return;

	m_data.clear();
	m_batches.clear();
	m_items.clear();
	m_items.reserve(visible.size());
	std::unordered_map<InstanceKey, size_t, InstanceHash> groups;
	for (size_t i = 0; i < visible.size(); ++i)
	{
		auto* drawable = visible[i];
		if (!drawable->hasPass(RenderPassKind::Opaque)) continue;
		auto* mesh = dynamic_cast<StaticMeshRenderer*>(drawable);
		// Preserve ordering across non-batched draws and explicit order boundaries.
		auto* other = mesh && mesh->m_lodCoverage < 1.f ? mesh->transitionMesh() : nullptr;
		if (!mesh || !mesh->canInstance(mesh->renderMesh()) || (other && !mesh->canInstance(other)))
		{
			groups.clear();
			m_items.push_back({drawable, nullptr, noIndex, noIndex, false});
			continue;
		}
		if (i && (drawable->pass() != visible[i - 1]->pass() || drawable->Order() != visible[i - 1]->Order()))
			groups.clear();
		auto append = [&](Mesh* geometry, bool secondary) {
			const size_t index = m_items.size();
			const InstanceKey key{geometry, mesh->material(0), mesh->m_lodCoverage < 1.f,
				mesh->getNode()->layer(), mesh->receiveShadows, mesh->getShadowCastingMode() == ShadowCastingMode::TwoSided};
			auto [group, inserted] = groups.try_emplace(key, m_batches.size());
			m_items.push_back({drawable, mesh, group->second, noIndex, secondary});
			if (inserted)
				m_batches.push_back({index, index});
			else
			{
				auto& batch = m_batches[group->second];
				m_items[batch.last].next = index;
				batch.last = index;
				++batch.count;
			}
		};
		append(mesh->renderMesh(), false);
		if (other) append(other, true);
	}

	if (m_items.size() > UINT32_MAX / sizeof(Instance)) return;
	const bool localLights = !scene.shadows().casting() && (!scene.Points().empty() || !scene.Spots().empty());
	for (auto& batch : m_batches)
	{
		if (batch.count < 2) continue;
		batch.offset = uint32_t(m_data.size());
		for (size_t i = batch.first; i != noIndex; i = m_items[i].next)
		{
			auto& instance = m_data.emplace_back();
			const auto& item = m_items[i];
			instance.world = item.drawable->getNode()->worldMatrix();
			mat4 inverse;
			glm_mat4_inv(instance.world.v, inverse);
			glm_mat4_transpose_to(inverse, instance.normal.v);
			// Normals use xyz only. Keep the storage stride identical for both shader variants.
			if (item.renderer->m_lodCoverage < 1.f)
				instance.normal._44 = item.secondary ? -item.renderer->m_lodCoverage : item.renderer->m_lodCoverage;
			if (localLights && !scene.picking())
				writeObjectLights(&scene, item.drawable->worldBounds(), item.drawable->getNode()->layer(), instance.lights.data());
			else
			{
				instance.lights.fill(0.f);
				if (scene.picking()) instance.lights[0] = scene.pickId(item.drawable->getNode());
			}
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
	if (!m_ready)
	{
		for (auto* drawable : visible)
			if (drawable->hasPass(RenderPassKind::Opaque))
				drawable->draw(cmd, pass, viewProj, RenderPassKind::Opaque);
		return;
	}
	for (size_t i = 0; i < m_items.size(); ++i)
	{
		const auto& item = m_items[i];
		if (!item.renderer)
		{
			item.drawable->draw(cmd, pass, viewProj, RenderPassKind::Opaque);
			continue;
		}
		const auto& batch = m_batches[item.group];
		if (batch.first != i) continue;
		if (batch.count > 1)
		{
			const uint32_t draws = item.renderer->drawMesh(cmd, pass, viewProj, RenderPassKind::Opaque,
				m_gpu->handle(), batch.offset, batch.count, item.secondary);
			if (draws)
			{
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
			single.renderer->drawMesh(cmd, pass, viewProj, RenderPassKind::Opaque, nullptr, 0, 1, single.secondary);
		}
	}
	TracyPlot("Static mesh instances", int64_t(m_stats.instances));
	TracyPlot("Instanced mesh draws", int64_t(m_stats.draws));
	TracyPlot("Equivalent unbatched mesh draws", int64_t(m_stats.unbatchedDraws));
}
