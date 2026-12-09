#include "JsonReflect.h"
#include "GpuObjects.h"
#include "MeshDrawable.h"
#include "Node.h"
#include "ResourceCache.h"
#include <cstring>
#include <cstdio>
#include <string>
#include <stdexcept>

nlohmann::json VibeJson::properties(const void* obj, const VibeClass* cls)
{
	const auto* super = cls->superName ? VibeRegistry::find(cls->superName) : nullptr;
	auto json = super ? properties(obj, super) : nlohmann::json::object();
	for (int i = 0; i < cls->propertyCount; i++)
	{
		const auto& p = cls->properties[i];
		const void* addr = static_cast<const char*>(obj) + p.offset;
		if (std::strcmp(p.type, "float") == 0)
		{
			const auto* values = static_cast<const float*>(addr);
			if (p.count <= 1) json[p.name] = values[0];
			else json[p.name] = std::vector<float>(values, values + p.count);
		}
		else if (std::strcmp(p.type, "bool") == 0)
			json[p.name] = *static_cast<const bool*>(addr);
		else
			throw std::runtime_error(std::string("Unsupported reflected property: ") + p.name);
	}
	return json;
}

static void writeSized(void* addr, int size, int value)
{
	if (size == 1)
		*static_cast<uint8_t*>(addr) = (uint8_t)value;
	else if (size == 2)
		*static_cast<uint16_t*>(addr) = (uint16_t)value;
	else if (size == 8)
		*static_cast<uint64_t*>(addr) = (uint64_t)value;
	else
		*static_cast<uint32_t*>(addr) = (uint32_t)value;
}

static bool Apply(void* obj, const VibeProperty& p, const nlohmann::json& j, SDL_GPUDevice* device)
{
	void* addr = static_cast<char*>(obj) + p.offset;
	if (const VibeEnum* e = VibeRegistry::findEnum(p.type))
	{
		int v = 0;
		bool ok = false;
		if (j.is_string())
		{
			const std::string s = j.get<std::string>();
			for (int i = 0; i < e->count; i++)
			{
				if (e->names[i] && std::strcmp(e->names[i], s.c_str()) == 0)
				{
					v = e->values[i];
					ok = true;
					break;
				}
			}
		}
		else if (j.is_number_integer())
		{
			v = j.get<int>();
			ok = true;
		}
		if (!ok)
			return false;
		writeSized(addr, e->size, v);
		return true;
	}
	if (std::strcmp(p.type, "Vector3") == 0)
	{
		auto* f = static_cast<float*>(addr);
		if (j.is_array())
		{
			int n = 3 < (int)j.size() ? 3 : (int)j.size();
			for (int i = 0; i < n; i++)
			{
				if (!j[i].is_number())
					return false;
				f[i] = j[i].get<float>();
			}
			return true;
		}
		if (!j.is_object())
			return false;
		const char* keys[] = { "x", "y", "z" };
		for (int i = 0; i < 3; i++)
		{
			if (!j.contains(keys[i]))
				continue;
			if (!j[keys[i]].is_number())
				return false;
			f[i] = j[keys[i]].get<float>();
		}
		return true;
	}
	if (std::strcmp(p.type, "Color") == 0)
	{
		auto* f = static_cast<float*>(addr);
		if (j.is_array())
		{
			int n = 4 < (int)j.size() ? 4 : (int)j.size();
			for (int i = 0; i < n; i++)
			{
				if (!j[i].is_number())
					return false;
				f[i] = j[i].get<float>();
			}
			return true;
		}
		if (!j.is_object())
			return false;
		const char* keys[] = { "r", "g", "b", "a" };
		for (int i = 0; i < 4; i++)
		{
			if (!j.contains(keys[i]))
				continue;
			if (!j[keys[i]].is_number())
				return false;
			f[i] = j[keys[i]].get<float>();
		}
		return true;
	}
	if (std::strcmp(p.type, "float") == 0)
	{
		auto* f = static_cast<float*>(addr);
		if (p.count <= 1)
		{
			if (!j.is_number())
				return false;
			f[0] = j.get<float>();
			return true;
		}
		if (!j.is_array())
			return false;
		int n = p.count < (int)j.size() ? p.count : (int)j.size();
		for (int i = 0; i < n; i++)
		{
			if (!j[i].is_number())
				return false;
			f[i] = j[i].get<float>();
		}
		return true;
	}
	if (std::strcmp(p.type, "bool") == 0)
	{
		if (j.is_boolean())
			*static_cast<bool*>(addr) = j.get<bool>();
		else if (j.is_number())
			*static_cast<bool*>(addr) = j.get<int>() != 0;
		else
			return false;
		return true;
	}
	if (p.typeClass && p.typeClass->isInherit<Resource>())
	{
		auto* slot = static_cast<SharedPtr<Resource>*>(addr);
		if (j.is_null() || (j.is_string() && j.get<std::string>().empty()))
		{
			*slot = nullptr;
			return true;
		}
		if (!j.is_string() || !p.typeClass->type)
			return false;
		SharedPtr<Resource> res = ResourceCache::get().load(*p.typeClass->type, j.get<std::string>());
		if (!res)
		{
			*slot = nullptr;
			return false;
		}
		*slot = res;
		return true;
	}
	return false;
}

bool VibeJson::load(void* obj, const VibeClass* cls, const nlohmann::json& j, SDL_GPUDevice* device)
{
	if (!obj || !cls || !j.is_object())
		return false;
	bool ok = true;
	if (cls->superName)
	{
		if (const VibeClass* super = VibeRegistry::find(cls->superName))
			ok = load(obj, super, j, device) && ok;
	}
	for (int i = 0; i < cls->propertyCount; i++)
	{
		const VibeProperty& p = cls->properties[i];
		if (!p.name || !j.contains(p.name))
			continue;
		ok = Apply(obj, p, j.at(p.name), device) && ok;
	}
	return ok;
}

bool VibeJson::readFile(const char* path, nlohmann::json& out)
{
	if (!path || !path[0])
		return false;
	FILE* fp = fopen(path, "rb");
	if (!fp)
		return false;
	std::string text;
	char buf[4096];
	size_t n = 0;
	while ((n = fread(buf, 1, sizeof(buf), fp)) > 0)
		text.append(buf, n);
	fclose(fp);
	try
	{
		out = nlohmann::json::parse(text);
	}
	catch (...)
	{
		return false;
	}
	return true;
}

static bool loadMesh(Component& component, const nlohmann::json& json)
{
	auto* drawable = dynamic_cast<InstancedMeshDrawable*>(&component);
	if (!drawable || !json.contains("mesh")) return true;
	const auto& reference = json["mesh"];
	if (reference.is_null()) return true;
	if (!reference.is_string()) return false;
	auto resource = ResourceCache::get().load(typeid(Mesh), reference.get<std::string>());
	auto* mesh = static_cast<Mesh*>(resource.get());
	if (!mesh || mesh->skinned()) return false;
	if (reference == "builtin:plane")
	{
		auto material = makeShared<Material>();
		material->doubleSided = true;
		drawable->setMaterial(0, material.get());
	}
	drawable->setMesh(mesh);
	return true;
}

static Component* spawn(Node* node, const char* name)
{
	const VibeClass* cls = VibeRegistry::find(name);
	if (!cls || !cls->create || !cls->isInherit<Component>())
		return nullptr;
	Component* comp = static_cast<Component*>(cls->create());
	node->addComponent(comp);
	return comp;
}

static SharedPtr<Node> buildNode(const nlohmann::json& j, SDL_GPUDevice* device)
{
	if (!j.is_object() || (j.contains("name") && !j["name"].is_string()) ||
		(j.contains("children") && !j["children"].is_array()) ||
		(j.contains("components") && !j["components"].is_array()))
		return nullptr;
	SharedPtr<Node> node = makeShared<Node>();
	if (j.contains("name"))
		node->setName(j["name"].get<std::string>());
	if (!VibeJson::load(*node, j, device)) return nullptr;
	if (j.contains("dir"))
	{
		const auto& dir = j["dir"];
		if (!dir.is_array() || dir.size() != 3 ||
			!dir[0].is_number() || !dir[1].is_number() || !dir[2].is_number()) return nullptr;
		node->aim(Vector3(dir[0].get<float>(), dir[1].get<float>(), dir[2].get<float>()), node->position);
	}
	else
		node->applyTransform();
	if (j.contains("components") && j["components"].is_array())
	{
		for (const nlohmann::json& c : j["components"])
		{
			if (!c.is_object() || !c.contains("class") || !c["class"].is_string())
				return nullptr;
			Component* comp = spawn(node.get(), c["class"].get<std::string>().c_str());
			if (!comp || !VibeJson::load(comp, comp->getClass(), c, device) || !loadMesh(*comp, c))
				return nullptr;
		}
	}
	if (j.contains("children") && j["children"].is_array())
	{
		for (const nlohmann::json& c : j["children"])
		{
			SharedPtr<Node> child = buildNode(c, device);
			if (!child) return nullptr;
			node->addChild(child.get());
		}
	}
	return node;
}

SharedPtr<Node> VibeJson::loadNode(const nlohmann::json& node, SDL_GPUDevice* device)
{
	return buildNode(node, device);
}

SharedPtr<Node> VibeJson::loadScene(const char* path, SDL_GPUDevice* device)
{
	nlohmann::json json;
	if (!readFile(path, json) || !json.is_object() ||
		(!json.contains("name") && !json.contains("children") && !json.contains("components")))
		return nullptr;
	return loadNode(json, device);
}

bool VibeJson::load(void* obj, const VibeClass* cls, std::string_view text, SDL_GPUDevice* device)
{
	try
	{
		return load(obj, cls, nlohmann::json::parse(text.begin(), text.end()), device);
	}
	catch (...)
	{
		return false;
	}
}
