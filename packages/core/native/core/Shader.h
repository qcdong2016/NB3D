#pragma once

#include <string_view>
#include "GpuObjects.h"
#include "Shader.generated.h"

class Buffer;

NB3DClass()
class Shader : public GpuObject
{
	GENERATED_BODY()
public:
	static SharedPtr<Shader> create(SDL_GPUDevice* device, const SDL_GPUShaderCreateInfo& info);
	NB3DFunction()
	static bool setUiShaders(Buffer* data);
	static void clearUiShaders();
	static SDL_GPUComputePipeline* computePipeline(SDL_GPUDevice* device, std::string_view name,
		unsigned outputs, unsigned x, unsigned y);
	static SDL_GPUShaderFormat formats();
	static SharedPtr<Shader> loadUi(SDL_GPUDevice* device, std::string_view name);
	~Shader() override;
	SDL_GPUShader* handle() const { return shader_; }

private:
	Shader(SDL_GPUDevice* device, SDL_GPUShader* shader);
	SDL_GPUShader* shader_;
};
