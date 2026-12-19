#pragma once

#include "Resource.h"
#include "Texture2D.h"
#include <SDL3/SDL_gpu.h>
#include <cstdint>
#include <string>

class GpuObject : public RefCounted
{
public:
	SDL_GPUDevice* Device() const { return device_; }

protected:
	explicit GpuObject(SDL_GPUDevice* device) : device_(device) {}
	SDL_GPUDevice* device_;
};

class GpuBuffer : public GpuObject
{
public:
	static SharedPtr<GpuBuffer> create(SDL_GPUDevice* device, uint32_t size, SDL_GPUBufferUsageFlags usage);
	static SharedPtr<GpuBuffer> upload(SDL_GPUDevice* device, const void* data, uint32_t size, SDL_GPUBufferUsageFlags usage);
	~GpuBuffer() override;
	SDL_GPUBuffer* handle() const { return buf_; }
	uint32_t Size() const { return size_; }

private:
	GpuBuffer(SDL_GPUDevice* device, SDL_GPUBuffer* buf, uint32_t size);
	SDL_GPUBuffer* buf_;
	uint32_t size_;
};

class GpuSampler : public GpuObject
{
public:
	static SharedPtr<GpuSampler> create(SDL_GPUDevice* device, const SDL_GPUSamplerCreateInfo& info);
	static SharedPtr<GpuSampler> linearRepeat(SDL_GPUDevice* device);
	~GpuSampler() override;
	SDL_GPUSampler* handle() const { return sampler_; }

private:
	GpuSampler(SDL_GPUDevice* device, SDL_GPUSampler* sampler);
	SDL_GPUSampler* sampler_;
};

class GpuPipeline : public GpuObject
{
public:
	static SharedPtr<GpuPipeline> create(SDL_GPUDevice* device, const SDL_GPUGraphicsPipelineCreateInfo& info);
	~GpuPipeline() override;
	SDL_GPUGraphicsPipeline* handle() const { return pipe_; }

private:
	GpuPipeline(SDL_GPUDevice* device, SDL_GPUGraphicsPipeline* pipe);
	SDL_GPUGraphicsPipeline* pipe_;
};

class GpuTransferBuffer : public GpuObject
{
public:
	static SharedPtr<GpuTransferBuffer> create(SDL_GPUDevice* device, uint32_t size,
		SDL_GPUTransferBufferUsage usage = SDL_GPU_TRANSFERBUFFERUSAGE_UPLOAD);
	~GpuTransferBuffer() override;
	SDL_GPUTransferBuffer* handle() const { return xfer_; }
	void* map(bool cycle);
	void unmap();
	uint32_t Size() const { return size_; }

private:
	GpuTransferBuffer(SDL_GPUDevice* device, SDL_GPUTransferBuffer* xfer, uint32_t size);
	SDL_GPUTransferBuffer* xfer_;
	uint32_t size_;
};
