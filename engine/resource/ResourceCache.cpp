#include "ResourceCache.h"
#include "Reflect.h"

ResourceCache& ResourceCache::get()
{
	static ResourceCache s;
	return s;
}

void ResourceCache::setLoader(const std::type_info& type, Loader loader)
{
	if (loader)
		loaders_.insert_or_assign(&type, loader);
	else
		loaders_.erase(&type);
	std::erase_if(items_, [&type](const auto& entry) { return entry.first.type == &type; });
}

void ResourceCache::clear()
{
	items_.clear();
}

void ResourceCache::setDevice(SDL_GPUDevice* device)
{
	if (device_ != device) clear();
	device_ = device;
}

SharedPtr<Resource> ResourceCache::load(const std::type_info& type, const std::string& path)
{
	if (path.empty())
		return nullptr;
	Key key{ &type, path };
	auto it = items_.find(key);
	if (it != items_.end())
		return it->second;
	if (auto loader = loaders_.find(&type); loader != loaders_.end())
	{
		if (auto res = loader->second(device_, path))
		{
			items_.emplace(std::move(key), res);
			return res;
		}
	}
	const VibeClass* cls = VibeRegistry::find(type);
	if (!cls || !cls->create)
		return nullptr;
	auto* raw = static_cast<Resource*>(cls->create());
	if (!raw || !raw->load(path))
	{
		delete raw;
		return nullptr;
	}
	SharedPtr<Resource> res(raw);
	items_.emplace(std::move(key), res);
	return res;
}
