#include "Reflect.h"
#include <cstring>
#include <vector>

static auto& classes()
{
	static std::vector<SharedPtr<VibeClassInfo>> registry;
	return registry;
}

static auto& enums()
{
	static std::vector<const VibeEnum*> registry;
	return registry;
}

void VibeRegistry::add(VibeClassInfo* c)
{
	if (c)
		classes().emplace_back(c);
}

void VibeRegistry::addEnum(const VibeEnum* e)
{
	if (e)
		enums().push_back(e);
}

const VibeFunction* VibeClassInfo::findFunction(const char* name) const
{
	if (!name)
		return nullptr;
	for (const VibeClassInfo* c = this; c; c = c->superName ? VibeRegistry::find(c->superName) : nullptr)
	{
		for (int i = 0; i < c->functionCount; i++)
		{
			const VibeFunction* f = &c->functions[i];
			if (f->name && std::strcmp(f->name, name) == 0)
				return f;
		}
	}
	return nullptr;
}

VibeClassInfo* VibeRegistry::find(const char* name)
{
	if (!name)
		return nullptr;
	for (const auto& c : classes())
	{
		if (c->name && std::strcmp(c->name, name) == 0)
			return c.get();
	}
	return nullptr;
}

const VibeClassInfo* VibeRegistry::find(const std::type_info& type)
{
	for (const auto& c : classes())
	{
		if (c && c->type && *c->type == type)
			return c.get();
	}
	return nullptr;
}

const VibeEnum* VibeRegistry::findEnum(const char* name)
{
	if (!name)
		return nullptr;
	for (const VibeEnum* e : enums())
	{
		if (e->name && std::strcmp(e->name, name) == 0)
			return e;
	}
	return nullptr;
}

int VibeRegistry::count()
{
	return (int)classes().size();
}

VibeClassInfo* VibeRegistry::at(int i)
{
	if (i < 0 || i >= (int)classes().size())
		return nullptr;
	return classes()[i].get();
}

VibeClassInfo::VibeClassInfo(const char* name, const char* superName, const VibeFunction* functions, int functionCount,
	const VibeProperty* properties, int propertyCount, const VibeMeta* meta, int metaCount,
	const std::type_info* type, const std::type_info* superType, SharedPtr<RefCounted> (*create)())
	: name(name), superName(superName), functions(functions), functionCount(functionCount),
	  properties(properties), propertyCount(propertyCount), meta(meta), metaCount(metaCount),
	  type(type), superType(superType), create(create)
{
}

std::string VibeClassInfo::propertyName(int index) const
{
	return index >= 0 && index < propertyCount ? properties[index].name : "";
}

std::string VibeClassInfo::propertyType(int index) const
{
	return index >= 0 && index < propertyCount ? properties[index].type : "";
}

int VibeClassInfo::propertyFlags(int index) const
{
	return index >= 0 && index < propertyCount ? properties[index].flags : 0;
}

VibeClassInfo* VibeClassInfo::propertyTypeClass(int index) const
{
	return index >= 0 && index < propertyCount && properties[index].typeClass ? properties[index].typeClass() : nullptr;
}

bool VibeClassInfo::editorComponent() const
{
	if (!create) return false;
	for (int i = 0; i < metaCount; ++i)
		if (std::string_view(meta[i].key) == "EditorHidden" && std::string_view(meta[i].value) == "true") return false;
	return true;
}

std::string VibeClassInfo::propertyMeta(int index, std::string key) const
{
	if (index < 0 || index >= propertyCount) return {};
	const auto& property = properties[index];
	for (int i = 0; i < property.metaCount; ++i)
		if (key == property.meta[i].key) return property.meta[i].value;
	return {};
}

std::string VibeClassInfo::classMeta(std::string key) const
{
	for (int i = 0; i < metaCount; ++i)
		if (key == meta[i].key) return meta[i].value;
	return {};
}

VibeClassInfo* VibeRegistry::find(std::string name)
{
	return find(name.c_str());
}

std::vector<std::string> VibeRegistry::enumNames(std::string name)
{
	std::vector<std::string> result;
	if (const auto* type = findEnum(name.c_str()))
		for (int i = 0; i < type->count; ++i) result.emplace_back(type->names[i]);
	return result;
}

std::vector<double> VibeRegistry::enumValues(std::string name)
{
	const auto* type = findEnum(name.c_str());
	return type ? std::vector<double>(type->values, type->values + type->count) : std::vector<double>();
}
