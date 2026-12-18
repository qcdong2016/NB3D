#pragma once
#include "GpuObjects.h"
#include "Material.h"
#include "Mesh.h"
#include "Shader.h"
#include <SDL3/SDL_gpu.h>
#include <cstdint>
#include <unordered_map>

class PipelineCache
{
public:
	static PipelineCache& get();
	bool init(SDL_GPUDevice* device, SDL_GPUTextureFormat color);
	SDL_GPUDevice* device() const { return m_device; }
	SDL_GPUTextureFormat format() const { return m_format; }
	void shutdown();
	bool ready(MaterialKind kind, bool skinned = false, bool instanced = false) const;
	Shader* vertex(MaterialKind kind, bool skinned = false) const;
	Shader* fragment(MaterialKind kind, bool skinned = false) const;
	const Material& defaultMaterial() const { return *m_defaultMaterial; }
	SDL_GPUGraphicsPipeline* get(const Material& material, const MeshVertexBufferLayout& layout, const VertexBind* attrs,
		uint32_t nattr, bool alpha, bool depthWrite, bool instanced = false);

private:
	struct Stage
	{
		SharedPtr<Shader> vs;
		SharedPtr<Shader> fs;
	};

	const Stage* Slot(MaterialKind kind, bool skinned, bool instanced = false) const;

	SDL_GPUDevice* m_device = nullptr;
	SDL_GPUTextureFormat m_format = SDL_GPU_TEXTUREFORMAT_INVALID;
	bool m_ready = false;
	SharedPtr<Material> m_defaultMaterial;
	Stage m_lit;
	Stage m_skin;
	Stage m_instanced;
	Stage m_water;
	Stage m_layered;
	Stage m_river;
	std::unordered_map<uint64_t, SharedPtr<GpuPipeline>> m_cache;
};
