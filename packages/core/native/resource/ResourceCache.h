#pragma once
#include "GpuObjects.h"
#include "ResourceCache.generated.h"
#include <cstdint>
#include <string>
#include <typeinfo>
#include <unordered_map>

NB3DClass()
class ResourceCache
{
	GENERATED_BODY()
public:
	static ResourceCache& get();

	NB3DFunction({ Type: "Resource" })
	SharedPtr<Resource> load(const std::type_info& type, const std::string& path);

	template<class T>
	SharedPtr<T> load(const std::string& path)
	{
		SharedPtr<Resource> res = load(typeid(T), path);
		SharedPtr<T> out;
		if (res)
			out.staticCast(res);
		return out;
	}

	using Loader = SharedPtr<Resource> (*)(SDL_GPUDevice*, const std::string&);
	void setLoader(const std::type_info& type, Loader loader);
	void clear();
	void setDevice(SDL_GPUDevice* device);
	SDL_GPUDevice* device() const { return device_; }

private:
	struct Key
	{
		const std::type_info* type = nullptr;
		std::string path;
		bool operator==(const Key& o) const { return type == o.type && path == o.path; }
	};
	struct Hash
	{
		size_t operator()(const Key& k) const
		{
			return std::hash<uintptr_t>{}((uintptr_t)k.type) ^ (std::hash<std::string>{}(k.path) << 1);
		}
	};

	SDL_GPUDevice* device_ = nullptr;
	std::unordered_map<const std::type_info*, Loader> loaders_;
	std::unordered_map<Key, SharedPtr<Resource>, Hash> items_;
};
