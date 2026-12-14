#pragma once
#include "AnimationClip.h"
#include "Mesh.h"
#include "StandardMaterial.h"
#include "json.hpp"
#include "ModelAsset.generated.h"

VibeClass()
class ModelAsset
{
	GENERATED_BODY()
public:
	static void write(const std::string& path, const nlohmann::json& info,
		const nlohmann::json& meshes, const nlohmann::json& clips, const nlohmann::json& textures);
	VibeFunction()
	static std::string info(std::string path);
	VibeFunction()
	static SharedPtr<Mesh> loadMesh(std::string path, int part, bool asStatic = false);
	VibeFunction()
	static SharedPtr<AnimationClip> loadClip(std::string path, int index);
	VibeFunction()
	static SharedPtr<StandardMaterial> loadMaterial(std::string path, int index);
	VibeFunction()
	static bool exportTexture(std::string path, int index, std::string output);
};
