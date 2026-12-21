#include "Reflect.h"
#include <cstring>
#include <vector>

static auto& classes()
{
	static std::vector<SharedPtr<NB3DClassInfo>> registry;
	return registry;
}

static auto& enums()
{
	static std::vector<const NB3DEnum*> registry;
	return registry;
}

void NB3DRegistry::add(NB3DClassInfo* c)
{
	if (c)
		classes().emplace_back(c);
}

void NB3DRegistry::addEnum(const NB3DEnum* e)
{
	if (e)
		enums().push_back(e);
}

const NB3DFunction* NB3DClassInfo::findFunction(const char* name) const
{
	if (!name)
		return nullptr;
	for (const NB3DClassInfo* c = this; c; c = c->superName ? NB3DRegistry::find(c->superName) : nullptr)
	{
		for (int i = 0; i < c->functionCount; i++)
		{
			const NB3DFunction* f = &c->functions[i];
			if (f->name && std::strcmp(f->name, name) == 0)
				return f;
		}
	}
	return nullptr;
}

NB3DClassInfo* NB3DRegistry::find(const char* name)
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

const NB3DClassInfo* NB3DRegistry::find(const std::type_info& type)
{
	for (const auto& c : classes())
	{
		if (c && c->type && *c->type == type)
			return c.get();
	}
	return nullptr;
}

const NB3DEnum* NB3DRegistry::findEnum(const char* name)
{
	if (!name)
		return nullptr;
	for (const NB3DEnum* e : enums())
	{
		if (e->name && std::strcmp(e->name, name) == 0)
			return e;
	}
	return nullptr;
}

int NB3DRegistry::count()
{
	return (int)classes().size();
}

NB3DClassInfo* NB3DRegistry::at(int i)
{
	if (i < 0 || i >= (int)classes().size())
		return nullptr;
	return classes()[i].get();
}

NB3DClassInfo::NB3DClassInfo(const char* name, const char* superName, const NB3DFunction* functions, int functionCount,
	const NB3DProperty* properties, int propertyCount, const NB3DMeta* meta, int metaCount,
	const std::type_info* type, const std::type_info* superType, SharedPtr<RefCounted> (*create)())
	: name(name), superName(superName), functions(functions), functionCount(functionCount),
	  properties(properties), propertyCount(propertyCount), meta(meta), metaCount(metaCount),
	  type(type), superType(superType), create(create)
{
}

std::string NB3DClassInfo::propertyName(int index) const
{
	return index >= 0 && index < propertyCount ? properties[index].name : "";
}

std::string NB3DClassInfo::propertyType(int index) const
{
	return index >= 0 && index < propertyCount ? properties[index].type : "";
}

int NB3DClassInfo::propertyFlags(int index) const
{
	return index >= 0 && index < propertyCount ? properties[index].flags : 0;
}

NB3DClassInfo* NB3DClassInfo::propertyTypeClass(int index) const
{
	return index >= 0 && index < propertyCount && properties[index].typeClass ? properties[index].typeClass() : nullptr;
}

bool NB3DClassInfo::editorComponent() const
{
	if (!create) return false;
	for (int i = 0; i < metaCount; ++i)
		if (std::string_view(meta[i].key) == "EditorHidden" && std::string_view(meta[i].value) == "true") return false;
	return true;
}

std::string NB3DClassInfo::propertyMeta(int index, std::string key) const
{
	if (index < 0 || index >= propertyCount) return {};
	const auto& property = properties[index];
	for (int i = 0; i < property.metaCount; ++i)
		if (key == property.meta[i].key) return property.meta[i].value;
	return {};
}

std::string NB3DClassInfo::classMeta(std::string key) const
{
	for (int i = 0; i < metaCount; ++i)
		if (key == meta[i].key) return meta[i].value;
	return {};
}

NB3DClassInfo* NB3DRegistry::find(std::string name)
{
	return find(name.c_str());
}

std::vector<std::string> NB3DRegistry::enumNames(std::string name)
{
	std::vector<std::string> result;
	if (const auto* type = findEnum(name.c_str()))
		for (int i = 0; i < type->count; ++i) result.emplace_back(type->names[i]);
	return result;
}

std::vector<double> NB3DRegistry::enumValues(std::string name)
{
	const auto* type = findEnum(name.c_str());
	return type ? std::vector<double>(type->values, type->values + type->count) : std::vector<double>();
}
