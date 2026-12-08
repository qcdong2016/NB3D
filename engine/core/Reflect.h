#pragma once
#include <cstddef>
#include <cstdint>
#include <type_traits>
#include <typeinfo>

namespace VibeProp {
constexpr uint32_t EditAnywhere = 1u << 0;
constexpr uint32_t VisibleAnywhere = 1u << 1;
constexpr uint32_t BlueprintReadWrite = 1u << 2;
constexpr uint32_t BlueprintReadOnly = 1u << 3;
}

struct VibeMeta {
	const char* key;
	const char* value;
};

struct VibeParam {
	const char* name;
	const char* type;
};

using VibeInvoke = void (*)(void* self, void** args, void* ret);

struct VibeFunction {
	const char* name;
	const char* displayName;
	const char* ret;
	const VibeParam* params;
	int paramCount;
	const VibeMeta* script;
	int scriptCount;
	const VibeMeta* meta;
	int metaCount;
	const VibeMeta* editor;
	int editorCount;
	VibeInvoke invoke;
};

struct VibeClass;

struct VibeProperty {
	const char* name;
	const char* type;
	const char* displayName;
	uint32_t flags;
	const VibeMeta* meta;
	int metaCount;
	size_t offset;
	int count;
	const VibeClass* typeClass;
};

struct VibeEnum {
	const char* name;
	const char* const* names;
	const int* values;
	int count;
	int size;
};

template<class T, class M>
size_t VibeMemberOffset(M T::* member)
{
	alignas(T) unsigned char storage[sizeof(T)];
	auto* obj = reinterpret_cast<T*>(storage);
	return (size_t)(reinterpret_cast<const char*>(&(obj->*member)) - reinterpret_cast<const char*>(obj));
}

struct VibeClass {
	const char* name;
	const char* superName;
	const VibeFunction* functions;
	int functionCount;
	const VibeProperty* properties;
	int propertyCount;
	const VibeMeta* meta;
	int metaCount;
	const std::type_info* type;
	const std::type_info* superType;
	void* (*create)();

	template<class T>
	bool isType() const
	{
		return type && *type == typeid(T);
	}

	template<class T>
	bool isInherit() const;
	const VibeFunction* findFunction(const char* name) const;
};

struct VibeRegistry {
	static void add(const VibeClass* c);
	static void addEnum(const VibeEnum* e);
	static const VibeClass* find(const char* name);
	static const VibeClass* find(const std::type_info& type);
	static const VibeEnum* findEnum(const char* name);
	static int count();
	static const VibeClass* at(int i);
};

template<class T>
bool VibeClass::isInherit() const
{
	for (const VibeClass* c = this; c; c = c->superName ? VibeRegistry::find(c->superName) : nullptr)
	{
		if (c->isType<T>())
			return true;
		if (c->superType && *c->superType == typeid(T))
			return true;
	}
	return false;
}

#define VibeClass(...)
#define VibeStruct(...)
#define VibeEnum(...)
#define VibeFunction(...)
#define VibeProperty(...)

#define VIBEreflect_CAT_INNER(a, b) a##b
#define VIBEreflect_CAT(a, b) VIBEreflect_CAT_INNER(a, b)
#define VIBEreflect_BODY_3(file, line) VIBEreflect_CAT(VIBEreflect_CAT(VIBEreflect_, file), VIBEreflect_CAT(_, VIBEreflect_CAT(line, _GENERATED_BODY)))
#define VIBEreflect_BODY_2(file, line) VIBEreflect_BODY_3(file, line)
#define GENERATED_BODY() VIBEreflect_BODY_2(VIBEreflect_FILE_ID, __LINE__)
