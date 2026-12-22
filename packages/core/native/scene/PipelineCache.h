#pragma once
#include "GpuObjects.h"
#include "Material.h"
#include "Mesh.h"
#include "StandardMaterial.h"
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
	SharedPtr<GpuPipeline>& passPipeline(MaterialKind kind, uint32_t variant)
	{
		return m_passPipelines[(uint64_t(kind) << 32) | variant];
	}
	void setDefaultMaterial(StandardMaterial* material);
	void setPassShader(MaterialKind kind, PassShader* shader);
	const MeshShaderStages* pass(MaterialKind kind) const;
	bool ready() const { return m_ready && m_defaultMaterial; }
	const Material& defaultMaterial() const { return *m_defaultMaterial; }
	SDL_GPUGraphicsPipeline* get(const Material& material, const MeshVertexBufferLayout& layout, const VertexBind* attrs,
		uint32_t nattr, bool alpha, bool depthWrite, bool instanced = false, bool crossFade = false,
		bool scalarTarget = false, bool twoSided = false);

private:
	SDL_GPUDevice* m_device = nullptr;
	SDL_GPUTextureFormat m_format = SDL_GPU_TEXTUREFORMAT_INVALID;
	bool m_ready = false;
	SharedPtr<StandardMaterial> m_defaultMaterial;
	std::unordered_map<MaterialKind, SharedPtr<PassShader>> m_passes;
	std::unordered_map<uint64_t, SharedPtr<GpuPipeline>> m_passPipelines;
	std::unordered_map<uint64_t, SharedPtr<GpuPipeline>> m_cache;
};
