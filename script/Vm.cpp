#include "Vm.h"
#include "classes.binding.h"
#include "Reflect.h"

static thread_local ScriptVM* g_vm = nullptr;

ScriptVM* ScriptVM::get()
{
	return g_vm;
}

void ScriptVM::set(ScriptVM* vm)
{
	g_vm = vm;
}


bool bindDerives(const std::type_info& type, const std::type_info& base)
{
	const std::type_info* cur = &type;
	for (int n = 0; cur && n < kBindClassCount; ++n)
	{
		const std::type_info* next = nullptr;
		for (int i = 0; i < kBindClassCount; ++i)
		{
			if (kBindClasses[i].type == *cur)
			{
				next = kBindClasses[i].superType;
				break;
			}
		}
		cur = next;
		if (cur && *cur == base)
			return true;
	}
	return false;
}

const VibeClass* bindClass(int index)
{
	if (index < 0 || index >= kBindClassCount)
		return nullptr;
	return VibeRegistry::find(kBindClasses[index].type);
}

const std::type_info& bindComponentType(const Component& component)
{
	for (auto* cls = component.getClass(); cls; cls = VibeRegistry::find(cls->superName))
	{
		for (const auto& binding : kBindClasses)
			if (cls->type && binding.type == *cls->type)
				return binding.type;
		if (!cls->superName) break;
	}
	return typeid(Component);
}

struct NopBox : Box
{
	const std::type_info& type() const override { return typeid(void); }
	void retain() override {}
	void release() override {}
};


struct BindLife
{
	const std::type_info& type;
	Box* (*wrap)(void*);
};

static const BindLife kBindExtra[] = {};

Box* bindWrap(void* ptr, const std::type_info& type)
{
	if (ptr)
	{
		for (int i = 0; i < kBindClassCount; ++i)
		{
			if (kBindClasses[i].type != type)
				continue;
			return kBindClasses[i].wrap(ptr);
		}
		for (const BindLife& e : kBindExtra)
		{
			if (e.type != type)
				continue;
			return e.wrap(ptr);
		}
	}
	(void)type;
	auto* b = new NopBox;
	b->ptr = ptr;
	return b;
}

void freeBox(Box* b)
{
	if (!b)
		return;
	b->release();
	delete b;
}

std::vector<std::string> Call::args() const
{
	std::vector<std::string> out;
	out.reserve(static_cast<size_t>(n()));
	for (int j = 0; j < n(); ++j)
		out.push_back(vm->argDump(j));
	return out;
}
