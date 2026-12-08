#include "Shader.h"
#include "Embed.h"
#include <SDL3/SDL.h>
#include "Log.h"
#include <algorithm>
#include <filesystem>
#include <string>
#include <vector>
#include <slang.h>
#include <slang-com-ptr.h>

namespace {

Slang::ComPtr<slang::IGlobalSession> g_session;

bool Session()
{
	if (g_session)
		return true;
	return SLANG_SUCCEEDED(slang::createGlobalSession(g_session.writeRef()));
}

void diagnose(slang::IBlob* blob)
{
	if (blob)
		LOG_ERROR("{}", static_cast<const char*>(blob->getBufferPointer()));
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

SharedPtr<Shader> Shader::compile(SDL_GPUDevice* device, SDL_GPUShaderStage stage, const char* path, const char* entry, const ShaderDefine* defines, int defineCount)
{
	if (!device || !path || !entry || !Session())
	{
		SDL_SetError("shader session");
		return nullptr;
	}

	SDL_GPUShaderFormat shaderFormats = SDL_GetGPUShaderFormats(device);
	std::vector<slang::TargetDesc> targets;
	if (shaderFormats & SDL_GPU_SHADERFORMAT_SPIRV)
	{
		slang::TargetDesc d{};
		d.format = SLANG_SPIRV;
		d.profile = g_session->findProfile("spirv_1_3");
		targets.push_back(d);
	}
	else if (shaderFormats & SDL_GPU_SHADERFORMAT_DXBC)
	{
		slang::TargetDesc d{};
		d.format = SLANG_DXBC;
		d.profile = g_session->findProfile("sm_5_0");
		targets.push_back(d);
	}
	else if (shaderFormats & SDL_GPU_SHADERFORMAT_DXIL)
	{
		slang::TargetDesc d{};
		d.format = SLANG_DXIL;
		targets.push_back(d);
	}
	else if (shaderFormats & SDL_GPU_SHADERFORMAT_MSL)
	{
		slang::TargetDesc d{};
		d.format = SLANG_METAL;
		targets.push_back(d);
	}
	if (targets.empty())
	{
		SDL_SetError("shader format");
		return nullptr;
	}

	std::filesystem::path shaderPath(path);
	std::vector<std::string> searchStorage;
	if (shaderPath.has_parent_path())
		searchStorage.push_back(shaderPath.parent_path().string());
	std::vector<const char*> search;
	for (auto& s : searchStorage)
		search.push_back(s.c_str());

	slang::SessionDesc desc{};
	desc.structureSize = sizeof(desc);
	desc.defaultMatrixLayoutMode = SLANG_MATRIX_LAYOUT_COLUMN_MAJOR;
	desc.targets = targets.data();
	desc.targetCount = (SlangInt)targets.size();
	desc.searchPaths = search.empty() ? nullptr : search.data();
	desc.searchPathCount = (SlangInt)search.size();
	slang::PreprocessorMacroDesc macros[8]{};
	int macroCount = defineCount < 0 ? 0 : defineCount;
	if (macroCount > 8)
		macroCount = 8;
	for (int i = 0; i < macroCount; ++i)
	{
		macros[i].name = defines[i].name;
		macros[i].value = defines[i].value ? defines[i].value : "1";
	}
	if (macroCount)
	{
		desc.preprocessorMacros = macros;
		desc.preprocessorMacroCount = macroCount;
	}

	Slang::ComPtr<slang::ISession> session;
	Slang::ComPtr<slang::IBlob> diagnostics;
	g_session->createSession(desc, session.writeRef());
	if (!session)
		return nullptr;

	std::string moduleName = shaderPath.stem().string();
	std::string fileName = shaderPath.filename().string();
	const VibeEmbed* emb = vibeEmbedFind(fileName.c_str());
	slang::IModule* module = emb
		? session->loadModuleFromSourceString(moduleName.c_str(), fileName.c_str(), emb->data, diagnostics.writeRef())
		: session->loadModule(moduleName.c_str(), diagnostics.writeRef());
	diagnose(diagnostics);
	diagnostics = nullptr;
	if (!module)
	{
		SDL_SetError("Failed to open shader");
		return nullptr;
	}

	Slang::ComPtr<slang::IEntryPoint> entryPtr;
	module->findEntryPointByName(entry, entryPtr.writeRef());
	if (!entryPtr)
	{
		SDL_SetError("Failed to find entry point: %s", entry);
		return nullptr;
	}

	slang::IComponentType* parts[] = { module, entryPtr };
	Slang::ComPtr<slang::IComponentType> program;
	session->createCompositeComponentType(parts, 2, program.writeRef(), diagnostics.writeRef());
	diagnose(diagnostics);
	diagnostics = nullptr;
	if (!program)
		return nullptr;

	Slang::ComPtr<slang::IComponentType> linked;
	program->link(linked.writeRef(), diagnostics.writeRef());
	diagnose(diagnostics);
	diagnostics = nullptr;
	if (!linked)
		return nullptr;

	Slang::ComPtr<slang::IBlob> codeBlob;
	linked->getEntryPointCode(0, 0, codeBlob.writeRef(), diagnostics.writeRef());
	diagnose(diagnostics);
	diagnostics = nullptr;
	if (!codeBlob || !codeBlob->getBufferSize())
		return nullptr;

	SDL_GPUShaderFormat format;
	switch (targets[0].format)
	{
	case SLANG_SPIRV: format = SDL_GPU_SHADERFORMAT_SPIRV; break;
	case SLANG_DXBC: format = SDL_GPU_SHADERFORMAT_DXBC; break;
	case SLANG_DXIL: format = SDL_GPU_SHADERFORMAT_DXIL; break;
	case SLANG_METAL: format = SDL_GPU_SHADERFORMAT_MSL; break;
	default:
		SDL_SetError("Invalid Format");
		return nullptr;
	}

	Uint32 sampledTextures = 0, samplerStates = 0, storageBuffers = 0, storageTextures = 0, uniforms = 0;
	SlangStage want = stage == SDL_GPU_SHADERSTAGE_VERTEX ? SLANG_STAGE_VERTEX :
		stage == SDL_GPU_SHADERSTAGE_FRAGMENT ? SLANG_STAGE_FRAGMENT : SLANG_STAGE_NONE;

	auto accept = [&](slang::VariableLayoutReflection* parameter) {
		if (!parameter)
			return false;
		SlangStage ps = parameter->getStage();
		return ps == SLANG_STAGE_NONE || ps == want;
	};
	auto classify = [&](slang::TypeReflection* tl) {
		auto kind = tl->getKind();
		if (kind == slang::TypeReflection::Kind::SamplerState)
		{
			if (want != SLANG_STAGE_VERTEX)
				samplerStates++;
			return;
		}
		if (kind == slang::TypeReflection::Kind::ShaderStorageBuffer)
		{
			storageBuffers++;
			return;
		}
		if (kind == slang::TypeReflection::Kind::Resource)
		{
			unsigned base = (unsigned)tl->getResourceShape() & (unsigned)SLANG_RESOURCE_BASE_SHAPE_MASK;
			SlangResourceAccess access = tl->getResourceAccess();
			if (base == SLANG_STRUCTURED_BUFFER || base == SLANG_BYTE_ADDRESS_BUFFER)
			{
				storageBuffers++;
				return;
			}
			if (access == SLANG_RESOURCE_ACCESS_READ_WRITE || access == SLANG_RESOURCE_ACCESS_WRITE ||
				access == SLANG_RESOURCE_ACCESS_APPEND || access == SLANG_RESOURCE_ACCESS_CONSUME ||
				access == SLANG_RESOURCE_ACCESS_RASTER_ORDERED || access == SLANG_RESOURCE_ACCESS_FEEDBACK)
				storageTextures++;
			else if (want != SLANG_STAGE_VERTEX)
				sampledTextures++;
			return;
		}
		if (kind == slang::TypeReflection::Kind::ConstantBuffer)
			uniforms++;
	};

	slang::ProgramLayout* layout = linked->getLayout(0, diagnostics.writeRef());
	diagnose(diagnostics);
	diagnostics = nullptr;
	if (!layout)
		return nullptr;
	for (uint32_t i = 0; i < layout->getParameterCount(); i++)
	{
		auto* parameter = layout->getParameterByIndex(i);
		if (accept(parameter))
			classify(parameter->getType());
	}
	if (layout->getEntryPointCount() > 0)
	{
		auto* ep = layout->getEntryPointByIndex(0);
		if (ep->getStage() == want)
		{
			for (uint32_t i = 0; i < ep->getParameterCount(); i++)
			{
				auto* parameter = ep->getParameterByIndex(i);
				if (accept(parameter))
					classify(parameter->getType());
			}
		}
	}

	SDL_GPUShaderCreateInfo info{};
	info.code = static_cast<const Uint8*>(codeBlob->getBufferPointer());
	info.code_size = codeBlob->getBufferSize();
	info.entrypoint = entry;
	info.format = format;
	info.stage = stage;
	// SDL binds textures and samplers as pairs, even when the shader declares them separately.
	info.num_samplers = std::max(sampledTextures, samplerStates);
	info.num_storage_buffers = storageBuffers;
	info.num_storage_textures = storageTextures;
	info.num_uniform_buffers = uniforms;
	return create(device, info);
}
