#pragma once

#include "Embed.h"
#include "GpuObjects.h"

struct ShaderDefine
{
	const char* name = nullptr;
	const char* value = nullptr;
};

class Shader : public GpuObject
{
public:
	static SharedPtr<Shader> create(SDL_GPUDevice* device, const SDL_GPUShaderCreateInfo& info);
	static SharedPtr<Shader> compile(SDL_GPUDevice* device, SDL_GPUShaderStage stage, const char* path, const char* entry, const ShaderDefine* defines = nullptr, int defineCount = 0);
	static SharedPtr<Shader> compile(SDL_GPUDevice* device, SDL_GPUShaderStage stage, const VibeEmbed& src, const char* entry, const ShaderDefine* defines = nullptr, int defineCount = 0)
	{
		return compile(device, stage, src.name, entry, defines, defineCount);
	}
	~Shader() override;
	SDL_GPUShader* handle() const { return shader_; }

private:
	Shader(SDL_GPUDevice* device, SDL_GPUShader* shader);
	SDL_GPUShader* shader_;
};
