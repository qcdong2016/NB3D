#pragma once
#include "Shader.h"
#include <unordered_map>
#include "MeshShader.generated.h"

struct MeshShaderStages
{
	SharedPtr<Shader> vs, motionVs;
	SharedPtr<Shader> fs;
	SharedPtr<Shader> fadeFs;
};

NB3DClass()
class MeshShader : public Resource
{
	GENERATED_BODY()
public:
	MeshShader() : Resource({}) {}
	bool load(const std::string& path) override;

	bool deforms = false;
	Uint32 textureCount = 0;
	MeshShaderStages lit, instanced, skin;
	std::unordered_map<uint64_t, SharedPtr<GpuPipeline>> pipelines;
};

NB3DClass()
class PassShader : public Resource
{
	GENERATED_BODY()
public:
	PassShader() : Resource({}) {}
	bool load(const std::string& path) override;
	MeshShaderStages stages;
};
