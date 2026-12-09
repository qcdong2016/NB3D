#include "Shader.h"
#include <string_view>

namespace {

struct CompiledShader
{
	std::string_view name;
	SDL_GPUShaderCreateInfo info;
};

#include "shaders.generated.h"

}

Shader::Shader(SDL_GPUDevice* device, SDL_GPUShader* shader) :
	GpuObject(device), shader_(shader)
{
}

Shader::~Shader()
{
	if (shader_)
		SDL_ReleaseGPUShader(device_, shader_);
}

SharedPtr<Shader> Shader::create(SDL_GPUDevice* device, const SDL_GPUShaderCreateInfo& info)
{
	if (!device)
		return nullptr;
	SDL_GPUShader* shader = SDL_CreateGPUShader(device, &info);
	if (!shader)
		return nullptr;
	return SharedPtr<Shader>(new Shader(device, shader));
}

SDL_GPUShaderFormat Shader::formats()
{
	SDL_GPUShaderFormat formats = 0;
	for (const auto& shader : shaders)
		formats |= shader.info.format;
	return formats;
}

SharedPtr<Shader> Shader::load(SDL_GPUDevice* device, std::string_view name)
{
	if (!device) return nullptr;
	const auto supported = SDL_GetGPUShaderFormats(device);
	for (const auto& shader : shaders)
		if (shader.name == name && (shader.info.format & supported))
			return create(device, shader.info);

	SDL_SetError("No compiled shader for %.*s and GPU formats 0x%x",
		static_cast<int>(name.size()), name.data(), static_cast<unsigned>(supported));
	return nullptr;
}
