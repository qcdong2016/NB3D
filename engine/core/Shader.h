#pragma once

#include <string_view>
#include "GpuObjects.h"

class Shader : public GpuObject
{
public:
	static SharedPtr<Shader> create(SDL_GPUDevice* device, const SDL_GPUShaderCreateInfo& info);
	static SDL_GPUShaderFormat formats();
	static SharedPtr<Shader> load(SDL_GPUDevice* device, std::string_view name);
	~Shader() override;
	SDL_GPUShader* handle() const { return shader_; }

private:
	Shader(SDL_GPUDevice* device, SDL_GPUShader* shader);
	SDL_GPUShader* shader_;
};
