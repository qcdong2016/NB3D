#include "Profiler.h"
#include "GpuObjects.h"
#include <SDL3/SDL.h>
#include <cstring>

GpuBuffer::GpuBuffer(SDL_GPUDevice* device, SDL_GPUBuffer* buf, uint32_t size) :
	GpuObject(device), buf_(buf), size_(size)
{
	NB3D_PROFILE_ALLOC(buffer, size_);
}

GpuBuffer::~GpuBuffer()
{
	NB3D_PROFILE_FREE(buffer, size_);
	if (buf_)
		SDL_ReleaseGPUBuffer(device_, buf_);
}

SharedPtr<GpuBuffer> GpuBuffer::create(SDL_GPUDevice* device, uint32_t size, SDL_GPUBufferUsageFlags usage)
{
	if (!device || !size)
		return nullptr;
	SDL_GPUBufferCreateInfo bi{};
	bi.usage = usage;
	bi.size = size;
	SDL_GPUBuffer* buf = SDL_CreateGPUBuffer(device, &bi);
	if (!buf)
		return nullptr;
	return SharedPtr<GpuBuffer>(new GpuBuffer(device, buf, size));
}

SharedPtr<GpuBuffer> GpuBuffer::upload(SDL_GPUDevice* device, const void* data, uint32_t size, SDL_GPUBufferUsageFlags usage)
{
	if (!data || !size)
		return nullptr;
	SharedPtr<GpuBuffer> buf = create(device, size, usage);
	if (!buf)
		return nullptr;
	SharedPtr<GpuTransferBuffer> xfer = GpuTransferBuffer::create(device, size);
	if (!xfer)
		return nullptr;
	void* map = xfer->map(false);
	if (!map)
		return nullptr;
	memcpy(map, data, size);
	xfer->unmap();
	SDL_GPUCommandBuffer* cmd = SDL_AcquireGPUCommandBuffer(device);
	if (!cmd)
		return nullptr;
	SDL_GPUCopyPass* copy = SDL_BeginGPUCopyPass(cmd);
	if (!copy)
	{
		SDL_CancelGPUCommandBuffer(cmd);
		return nullptr;
	}
	SDL_GPUTransferBufferLocation src{ xfer->handle(), 0 };
	SDL_GPUBufferRegion dst{ buf->handle(), 0, size };
	SDL_UploadToGPUBuffer(copy, &src, &dst, false);
	SDL_EndGPUCopyPass(copy);
	SDL_SubmitGPUCommandBuffer(cmd);
	return buf;
}

GpuSampler::GpuSampler(SDL_GPUDevice* device, SDL_GPUSampler* sampler) :
	GpuObject(device), sampler_(sampler)
{
}

GpuSampler::~GpuSampler()
{
	if (sampler_)
		SDL_ReleaseGPUSampler(device_, sampler_);
}

SharedPtr<GpuSampler> GpuSampler::create(SDL_GPUDevice* device, const SDL_GPUSamplerCreateInfo& info)
{
	if (!device)
		return nullptr;
	SDL_GPUSampler* sampler = SDL_CreateGPUSampler(device, &info);
	if (!sampler)
		return nullptr;
	return SharedPtr<GpuSampler>(new GpuSampler(device, sampler));
}

SharedPtr<GpuSampler> GpuSampler::linearRepeat(SDL_GPUDevice* device)
{
	SDL_GPUSamplerCreateInfo si{};
	si.min_filter = SDL_GPU_FILTER_LINEAR;
	si.mag_filter = SDL_GPU_FILTER_LINEAR;
	si.mipmap_mode = SDL_GPU_SAMPLERMIPMAPMODE_LINEAR;
	si.max_lod = 32.0f;
	si.address_mode_u = SDL_GPU_SAMPLERADDRESSMODE_REPEAT;
	si.address_mode_v = SDL_GPU_SAMPLERADDRESSMODE_REPEAT;
	si.address_mode_w = SDL_GPU_SAMPLERADDRESSMODE_REPEAT;
	return create(device, si);
}

GpuPipeline::GpuPipeline(SDL_GPUDevice* device, SDL_GPUGraphicsPipeline* pipe) :
	GpuObject(device), pipe_(pipe)
{
}

GpuPipeline::~GpuPipeline()
{
	if (pipe_)
		SDL_ReleaseGPUGraphicsPipeline(device_, pipe_);
}

SharedPtr<GpuPipeline> GpuPipeline::create(SDL_GPUDevice* device, const SDL_GPUGraphicsPipelineCreateInfo& info)
{
	if (!device)
		return nullptr;
	SDL_GPUGraphicsPipeline* pipe = SDL_CreateGPUGraphicsPipeline(device, &info);
	if (!pipe)
		return nullptr;
	return SharedPtr<GpuPipeline>(new GpuPipeline(device, pipe));
}

GpuTransferBuffer::GpuTransferBuffer(SDL_GPUDevice* device, SDL_GPUTransferBuffer* xfer, uint32_t size) :
	GpuObject(device), xfer_(xfer), size_(size)
{
	NB3D_PROFILE_ALLOC(transfer, size_);
}

GpuTransferBuffer::~GpuTransferBuffer()
{
	NB3D_PROFILE_FREE(transfer, size_);
	if (xfer_)
		SDL_ReleaseGPUTransferBuffer(device_, xfer_);
}

SharedPtr<GpuTransferBuffer> GpuTransferBuffer::create(SDL_GPUDevice* device, uint32_t size, SDL_GPUTransferBufferUsage usage)
{
	if (!device || !size)
		return nullptr;
	SDL_GPUTransferBufferCreateInfo info{};
	info.usage = usage;
	info.size = size;
	SDL_GPUTransferBuffer* xfer = SDL_CreateGPUTransferBuffer(device, &info);
	if (!xfer)
		return nullptr;
	return SharedPtr<GpuTransferBuffer>(new GpuTransferBuffer(device, xfer, size));
}

void* GpuTransferBuffer::map(bool cycle)
{
	if (!xfer_)
		return nullptr;
	return SDL_MapGPUTransferBuffer(device_, xfer_, cycle);
}

void GpuTransferBuffer::unmap()
{
	if (xfer_)
		SDL_UnmapGPUTransferBuffer(device_, xfer_);
}
