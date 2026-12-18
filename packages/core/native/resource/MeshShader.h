#pragma once
#include "Shader.h"
#include <unordered_map>
#include "MeshShader.generated.h"

struct MeshShaderStages
{
	SharedPtr<Shader> vs;
	SharedPtr<Shader> fs;
	SharedPtr<Shader> fadeFs;
};

VibeClass()
class MeshShader : public Resource
{
	GENERATED_BODY()
public:
	MeshShader() : Resource({}) {}
	bool load(const std::string& path) override;

	Uint32 textureCount = 0;
	MeshShaderStages lit, instanced, skin;
	std::unordered_map<uint64_t, SharedPtr<GpuPipeline>> pipelines;
};

VibeClass()
class PassShader : public Resource
{
	GENERATED_BODY()
public:
	PassShader() : Resource({}) {}
	bool load(const std::string& path) override;
	MeshShaderStages stages;
};
