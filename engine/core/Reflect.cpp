#include "Reflect.h"
#include <cstring>
#include <vector>

static std::vector<const VibeClass*> g_cls;
static std::vector<const VibeEnum*> g_enum;

void VibeRegistry::add(const VibeClass* c)
{
	if (c)
		g_cls.push_back(c);
}

void VibeRegistry::addEnum(const VibeEnum* e)
{
	if (e)
		g_enum.push_back(e);
}

const VibeFunction* VibeClass::findFunction(const char* name) const
{
	if (!name)
		return nullptr;
	for (const VibeClass* c = this; c; c = c->superName ? VibeRegistry::find(c->superName) : nullptr)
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

const VibeClass* VibeRegistry::find(const char* name)
{
	if (!name)
		return nullptr;
	for (const VibeClass* c : g_cls)
	{
		if (c->name && std::strcmp(c->name, name) == 0)
			return c;
	}
	return nullptr;
}

const VibeClass* VibeRegistry::find(const std::type_info& type)
{
	for (const VibeClass* c : g_cls)
	{
		if (c && c->type && *c->type == type)
			return c;
	}
	return nullptr;
}

const VibeEnum* VibeRegistry::findEnum(const char* name)
{
	if (!name)
		return nullptr;
	for (const VibeEnum* e : g_enum)
	{
		if (e->name && std::strcmp(e->name, name) == 0)
			return e;
	}
	return nullptr;
}

int VibeRegistry::count()
{
	return (int)g_cls.size();
}

const VibeClass* VibeRegistry::at(int i)
{
	if (i < 0 || i >= (int)g_cls.size())
		return nullptr;
	return g_cls[i];
}
