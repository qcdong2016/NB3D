#pragma once
#include "AnimationClip.h"
#include "Mesh.h"
#include "Skeleton.h"
#include "StandardMaterial.h"
#include "json.hpp"
#include "ModelAsset.generated.h"

NB3DClass()
class ModelAsset
{
	GENERATED_BODY()
public:
	static void write(const std::string& path, const nlohmann::json& info,
		const nlohmann::json& meshes, const nlohmann::json& clips, const nlohmann::json& textures,
		const nlohmann::json& skeletons);
	static nlohmann::json readSkeleton(const std::string& path);
	NB3DFunction()
	static SharedPtr<Skeleton> loadSkeleton(std::string path, int index);
	NB3DFunction()
	static std::string info(std::string path);
	NB3DFunction()
	static SharedPtr<Mesh> loadMesh(std::string path, int part, bool asStatic = false);
	NB3DFunction()
	static SharedPtr<AnimationClip> loadClip(std::string path, int index);
	NB3DFunction()
	static SharedPtr<StandardMaterial> loadMaterial(std::string path, int index);
	NB3DFunction()
	static bool exportTexture(std::string path, int index, std::string output);
};
