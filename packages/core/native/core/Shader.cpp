#include "Shader.h"
#include "Buffer.h"
#include "MeshShader.h"
#include "Filesystem.h"
#include "ResourceCache.h"
#include <limits>
#include <string_view>

namespace {

struct CompiledShader
{
	std::string name;
	std::string entry;
	bool compute{};
	SharedPtr<Buffer> code;
	SDL_GPUShaderCreateInfo info{};
	SDL_GPUComputePipeline* pipeline{};
	SDL_GPUDevice* device{};
};

std::vector<CompiledShader> uiShaders;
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

static bool readShaders(Buffer* data, std::vector<CompiledShader>& target, bool allowCompute = false)
{
	if (!data) return SDL_SetError("Missing shaders");
	Buffer input;
	input.buf = data->buf;
	const auto count = input.readVarint();
	if (input.err || !count || count > input.size())
		return SDL_SetError("Invalid shader count");

	std::vector<CompiledShader> loaded;
	for (uint64_t index = 0; index < count; ++index)
	{
		CompiledShader shader;
		shader.name = input.readString();
		shader.entry = input.readString();
		shader.info.format = shaderFormat(input.readString());
		const auto stage = input.readString();
		shader.code = input.readBytes();
		shader.compute = stage == "compute";
		if (shader.name.empty() || shader.entry.empty() || !shader.code->size() || !shader.info.format ||
			(stage != "vertex" && stage != "fragment" && !(allowCompute && shader.compute)))
			return SDL_SetError("Invalid shader %s", shader.name.c_str());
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
	if (input.pos != input.size()) return SDL_SetError("Trailing data in shaders");
	if (allowCompute) Shader::clearUiShaders();
	target = std::move(loaded);
	return true;
}

bool Shader::setUiShaders(Buffer* data)
{
	return readShaders(data, uiShaders, true);
}

void Shader::clearUiShaders()
{
	for (const auto& shader : uiShaders)
		if (shader.pipeline) SDL_ReleaseGPUComputePipeline(shader.device, shader.pipeline);
	uiShaders.clear();
}

SDL_GPUComputePipeline* Shader::computePipeline(SDL_GPUDevice* device,
	std::string_view name, unsigned outputs, unsigned x, unsigned y)
{
	for (auto& shader : uiShaders)
	{
		if (!shader.compute || shader.name != name || !(shader.info.format & SDL_GetGPUShaderFormats(device))) continue;
		if (shader.pipeline) return shader.device == device ? shader.pipeline : nullptr;
		SDL_GPUComputePipelineCreateInfo info{};
		info.format = shader.info.format;
		info.entrypoint = shader.entry.c_str();
		info.code = shader.code->buf.data();
		info.code_size = shader.code->buf.size();
		info.num_readonly_storage_buffers = 1;
		info.num_readwrite_storage_buffers = outputs;
		info.num_uniform_buffers = 1;
		info.threadcount_x = x;
		info.threadcount_y = y;
		info.threadcount_z = 1;
		shader.device = device;
		shader.pipeline = SDL_CreateGPUComputePipeline(device, &info);
		return shader.pipeline;
	}
	return nullptr;
}

SDL_GPUShaderFormat Shader::formats()
{
	SDL_GPUShaderFormat formats = 0;
	for (const auto& shader : uiShaders)
		formats |= shader.info.format;
	return formats;
}

static SharedPtr<Shader> loadStage(SDL_GPUDevice* device, const std::vector<CompiledShader>& stages, std::string_view name)
{
	if (!device) return nullptr;
	const auto supported = SDL_GetGPUShaderFormats(device);
	for (const auto& shader : stages)
	{
		if (shader.compute || shader.name != name || !(shader.info.format & supported)) continue;
		auto info = shader.info;
		info.entrypoint = shader.entry.c_str();
		info.code = shader.code->buf.data();
		info.code_size = shader.code->buf.size();
		return Shader::create(device, info);
	}

	SDL_SetError("No compiled shader for %.*s and GPU formats 0x%x",
		static_cast<int>(name.size()), name.data(), static_cast<unsigned>(supported));
	return nullptr;
}

SharedPtr<Shader> Shader::loadUi(SDL_GPUDevice* device, std::string_view name)
{
	return loadStage(device, uiShaders, name);
}

bool MeshShader::load(const std::string& path)
{
	auto* device = ResourceCache::get().device();
	std::vector<CompiledShader> stages;
	auto input = Filesystem::readBytes(path);
	if (!device || !input) return false;
	deforms = input->readVarint() != 0;
	auto binary = input->readBytes();
	if (input->err || !readShaders(binary.get(), stages)) return false;
	textureCount = 0;
	for (const auto& stage : stages)
	{
		const auto& info = stage.info;
		const bool vertex = info.stage == SDL_GPU_SHADERSTAGE_VERTEX;
		if (!stage.name.ends_with(vertex ? "-vertex" : "-fragment") ||
			info.num_samplers > (vertex ? 0u : 8u) || info.num_storage_textures ||
			info.num_storage_buffers > (vertex ? 1u : 2u) ||
			info.num_uniform_buffers > (stage.name == "skin-motion-vertex" ? 3u : 2u))
			return SDL_SetError("Unsupported mesh shader bindings in %s", stage.name.c_str());
		if (!vertex && info.num_samplers > 0)
		{
			if (textureCount && textureCount + 3 != info.num_samplers)
				return SDL_SetError("Inconsistent mesh shader texture bindings");
			if (info.num_samplers < 4) return SDL_SetError("Mesh shader missing view textures");
			textureCount = info.num_samplers - 3;
		}
	}
	auto loadPair = [&](MeshShaderStages& pair, const std::string& name) {
		pair.vs = loadStage(device, stages, name + "-vertex");
		pair.fs = loadStage(device, stages, name + "-fragment");
		return pair.vs && pair.fs;
	};
	if (!loadPair(lit, "lit") || !loadPair(instanced, "instance") || !loadPair(skin, "skin")) return false;
	lit.motionVs = loadStage(device, stages, "lit-motion-vertex");
	skin.motionVs = loadStage(device, stages, "skin-motion-vertex");
	if (!lit.motionVs || !skin.motionVs) return false;
	lit.fadeFs = loadStage(device, stages, "lit-fade-fragment");
	instanced.fadeFs = loadStage(device, stages, "instance-fade-fragment");
	if (!lit.fadeFs || !instanced.fadeFs) return false;
	pipelines.clear();
	path_ = path;
	return true;
}

bool PassShader::load(const std::string& path)
{
	auto* device = ResourceCache::get().device();
	std::vector<CompiledShader> stagesData;
	if (!device || !readShaders(Filesystem::readBytes(path).get(), stagesData)) return false;
	stages.vs = loadStage(device, stagesData, "vertex");
	stages.fs = loadStage(device, stagesData, "fragment");
	if (!stages.vs || !stages.fs) return false;
	for (const auto& stage : stagesData)
		if (stage.name == "fade-fragment")
		{
			stages.fadeFs = loadStage(device, stagesData, stage.name);
			if (!stages.fadeFs) return false;
			break;
		}
	path_ = path;
	return true;
}
