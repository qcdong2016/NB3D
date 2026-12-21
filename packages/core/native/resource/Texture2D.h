#pragma once
#include "Resource.h"
#include <SDL3/SDL_gpu.h>
#include <cstdint>
#include <string>
#include "Texture2D.generated.h"

VibeClass()
class Texture2D : public Resource
{
	GENERATED_BODY()
public:
	Texture2D();
	static SharedPtr<Texture2D> uploadKtx(SDL_GPUDevice* device, const uint8_t* bytes, size_t size);
	bool load(const std::string& path) override;
	static SharedPtr<Texture2D> create(SDL_GPUDevice* device, const SDL_GPUTextureCreateInfo& info, std::string path = {});
	static SharedPtr<Texture2D> uploadRGBA(SDL_GPUDevice* device, const void* rgba, uint32_t w, uint32_t h, std::string path = {});
	static SharedPtr<Texture2D> upload(SDL_GPUDevice* device, const void* pixels, uint32_t w, uint32_t h, int pitch, SDL_PixelFormat format, std::string path = {});
	~Texture2D() override;
	SDL_GPUDevice* Device() const { return device_; }
	SDL_GPUTexture* handle() const { return tex_; }
	uint32_t width() const { return w_; }
	uint32_t height() const { return h_; }

private:
	Texture2D(SDL_GPUDevice* device, SDL_GPUTexture* tex, uint32_t w, uint32_t h, std::string path);
	SDL_GPUDevice* device_;
	SDL_GPUTexture* tex_;
	uint32_t w_;
	uint32_t h_;
	uint64_t bytes_ = 0;
};
