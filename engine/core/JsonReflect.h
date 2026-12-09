#pragma once
#include "Ptr.h"
#include "Reflect.h"
#include "json.hpp"
#include <string_view>

class Node;

struct SDL_GPUDevice;

struct VibeJson {
	static nlohmann::json properties(const void* obj, const VibeClass* cls);
	static bool load(void* obj, const VibeClass* cls, const nlohmann::json& j, SDL_GPUDevice* device = nullptr);
	static bool load(void* obj, const VibeClass* cls, std::string_view text, SDL_GPUDevice* device = nullptr);
	static bool readFile(const char* path, nlohmann::json& out);
	static SharedPtr<Node> loadNode(const nlohmann::json& node, SDL_GPUDevice* device = nullptr);
	static SharedPtr<Node> loadScene(const char* path, SDL_GPUDevice* device = nullptr);

	template<class T>
	static bool load(T& obj, const nlohmann::json& j, SDL_GPUDevice* device = nullptr)
	{
		return load(&obj, T::staticClass(), j, device);
	}

	template<class T>
	static bool load(T& obj, std::string_view text, SDL_GPUDevice* device = nullptr)
	{
		return load(&obj, T::staticClass(), text, device);
	}
};
