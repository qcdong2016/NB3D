#pragma once
#include "MeshInstanceBatches.h"
#include "Texture2D.h"
#include <unordered_map>

class Camera;
class Light;

// Keep in sync with ViewData in mesh.slang. Each point light uses six consecutive views.
struct ShadowUniforms
{
	static constexpr int MaxViews = 16;
	Matrix projection[MaxViews];
	Vector4 bias[MaxViews]{};
	Vector4 splits{};
	Vector4 viewDepth{};
	Vector4 atlas{}; // grid width, inverse atlas size, cascade count, blend fraction
	Vector4 distance{}; // near, far, reserved
};
static_assert(sizeof(ShadowUniforms) == 1344);

class ShadowAtlas
{
public:
	void render(Scene& scene, RenderView& renderView, SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd, Camera& camera);
	const ShadowUniforms& uniforms() const { return m_uniforms; }
	int slot(const Light* light) const
	{
		auto it = m_slots.find(light);
		return it == m_slots.end() ? -1 : it->second;
	}
	SDL_GPUTextureSamplerBinding binding(SDL_GPUTextureSamplerBinding fallback) const
	{
		if (m_casting || !m_uniforms.atlas.x) return fallback;
		return {m_color->handle(), m_sampler->handle()};
	}

private:
	struct Caster
	{
		uint64_t node;
		const GpuBuffer* vertices;
		const GpuBuffer* indices;
		uint32_t first, count;
		bool twoSided;
		Matrix transform;
		bool operator==(const Caster& other) const;
	};
	struct View
	{
		bool valid = false, dirty = true;
		Matrix projection;
		std::vector<Caster> snapshot, next;
		RenderList list;
		MeshInstanceBatches batches;
		std::vector<Drawable*> casters;
	};
	bool allocate(SDL_GPUDevice* device, uint32_t size);
	std::vector<View> m_views;
	std::unordered_map<const Light*, int> m_slots;
	SharedPtr<Texture2D> m_color, m_depth;
	SharedPtr<GpuSampler> m_sampler;
	ShadowUniforms m_uniforms{};
	bool m_casting = false;
};
