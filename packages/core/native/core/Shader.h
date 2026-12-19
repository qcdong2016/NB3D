#pragma once

#include <string_view>
#include "GpuObjects.h"
#include "Shader.generated.h"

class Buffer;

VibeClass()
class Shader : public GpuObject
{
	GENERATED_BODY()
public:
	static SharedPtr<Shader> create(SDL_GPUDevice* device, const SDL_GPUShaderCreateInfo& info);
	VibeFunction()
	static bool setUiShaders(Buffer* data);
	static void clearUiShaders();
	static SDL_GPUComputePipeline* mipmapPipeline(SDL_GPUDevice* device);
	static SDL_GPUComputePipeline* particleCompute(SDL_GPUDevice* device);
	static SDL_GPUShaderFormat formats();
	static SharedPtr<Shader> loadUi(SDL_GPUDevice* device, std::string_view name);
	~Shader() override;
	SDL_GPUShader* handle() const { return shader_; }

private:
	Shader(SDL_GPUDevice* device, SDL_GPUShader* shader);
	SDL_GPUShader* shader_;
};
