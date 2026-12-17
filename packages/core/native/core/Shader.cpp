#include "Shader.h"
#include "Buffer.h"
#include <limits>
#include <string_view>

namespace {

struct CompiledShader
{
	std::string name;
	std::string entry;
	SharedPtr<Buffer> code;
	SDL_GPUShaderCreateInfo info{};
};

std::vector<CompiledShader> shaders;

SDL_GPUShaderFormat shaderFormat(std::string_view name)
{
	if (name == "spirv") return SDL_GPU_SHADERFORMAT_SPIRV;
	if (name == "metal") return SDL_GPU_SHADERFORMAT_MSL;
	if (name == "dxil") return SDL_GPU_SHADERFORMAT_DXIL;
	if (name == "dxbc") return SDL_GPU_SHADERFORMAT_DXBC;
	return SDL_GPU_SHADERFORMAT_INVALID;
}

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

bool Shader::setCompiledShaders(Buffer* data)
{
	if (!data) return SDL_SetError("Missing built-in shaders");
	Buffer input;
	input.buf = data->buf;
	const auto count = input.readVarint();
	if (input.err || !count || count > input.size())
		return SDL_SetError("Invalid built-in shader count");

	std::vector<CompiledShader> loaded;
	for (uint64_t index = 0; index < count; ++index)
	{
		CompiledShader shader;
		shader.name = input.readString();
		shader.entry = input.readString();
		shader.info.format = shaderFormat(input.readString());
		const auto stage = input.readString();
		shader.code = input.readBytes();
		if (shader.name.empty() || shader.entry.empty() || !shader.code->size() || !shader.info.format ||
			(stage != "vertex" && stage != "fragment"))
			return SDL_SetError("Invalid built-in shader %s", shader.name.c_str());
		shader.info.stage = stage == "vertex" ? SDL_GPU_SHADERSTAGE_VERTEX : SDL_GPU_SHADERSTAGE_FRAGMENT;
		for (auto* field : {&shader.info.num_samplers, &shader.info.num_storage_textures,
			&shader.info.num_storage_buffers, &shader.info.num_uniform_buffers})
		{
			const auto value = input.readVarint();
			if (input.err || value > std::numeric_limits<Uint32>::max())
				return SDL_SetError("Invalid shader resource count for %s", shader.name.c_str());
			*field = static_cast<Uint32>(value);
		}
		loaded.push_back(std::move(shader));
	}
	if (input.pos != input.size()) return SDL_SetError("Trailing data in built-in shaders");
	shaders = std::move(loaded);
	return true;
}

void Shader::clearBuiltins()
{
	shaders.clear();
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
	{
		if (shader.name != name || !(shader.info.format & supported)) continue;
		auto info = shader.info;
		info.entrypoint = shader.entry.c_str();
		info.code = shader.code->buf.data();
		info.code_size = shader.code->buf.size();
		return create(device, info);
	}

	SDL_SetError("No compiled shader for %.*s and GPU formats 0x%x",
		static_cast<int>(name.size()), name.data(), static_cast<unsigned>(supported));
	return nullptr;
}
