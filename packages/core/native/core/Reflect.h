#pragma once
#include <cstddef>
#include <cstdint>
#include <type_traits>
#include <typeinfo>
#include <string>
#include <vector>
#include "Ptr.h"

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

#include "Reflect.generated.h"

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

class VibeClassInfo;

struct VibeProperty {
	static constexpr size_t AccessorOffset = size_t(-1);
	const char* name;
	const char* type;
	const char* displayName;
	uint32_t flags;
	const VibeMeta* meta;
	int metaCount;
	size_t offset;
	int count;
	VibeClassInfo* (*typeClass)();
	void (*get)(void* self, void* value);
	void (*set)(void* self, const void* value);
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

VibeClass({ Constructible: false })
class VibeClassInfo : public RefCounted
{
	GENERATED_BODY()
public:
	VibeClassInfo(const char* name, const char* superName, const VibeFunction* functions, int functionCount,
		const VibeProperty* properties, int propertyCount, const VibeMeta* meta, int metaCount,
		const std::type_info* type, const std::type_info* superType, SharedPtr<RefCounted> (*create)());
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
	SharedPtr<RefCounted> (*create)();

	VibeProperty({ Name: "name", Type: "std::string", GetCall: "std::string(self->name)", ScriptOnly: true });
	VibeProperty({ Name: "superName", Type: "std::string", GetCall: "std::string(self->superName ? self->superName : \"\")", ScriptOnly: true });
	VibeProperty({ Name: "propertyCount", Type: "int", GetCall: "self->propertyCount", ScriptOnly: true });
	VibeProperty({ Name: "editorComponent", Type: "bool", Get: "editorComponent", ScriptOnly: true });
	bool editorComponent() const;
	VibeFunction()
	std::string propertyName(int index) const;
	VibeFunction()
	std::string propertyType(int index) const;
	VibeFunction()
	int propertyFlags(int index) const;
	VibeFunction()
	VibeClassInfo* propertyTypeClass(int index) const;
	VibeFunction()
	std::string propertyMeta(int index, std::string key) const;
	VibeFunction()
	std::string classMeta(std::string key) const;

	template<class T>
	bool isReflectedType() const
	{
		return type && *type == typeid(T);
	}

	template<class T>
	bool isReflectedSubclass() const;
	const VibeFunction* findFunction(const char* name) const;
};

VibeClass()
class VibeRegistry
{
	GENERATED_BODY()
public:
	static void add(VibeClassInfo* c);
	static void addEnum(const VibeEnum* e);
	static VibeClassInfo* find(const char* name);
	VibeFunction()
	static VibeClassInfo* find(std::string name);
	static const VibeClassInfo* find(const std::type_info& type);
	static const VibeEnum* findEnum(const char* name);
	VibeFunction()
	static int count();
	VibeFunction()
	static VibeClassInfo* at(int i);
	VibeFunction()
	static std::vector<std::string> enumNames(std::string name);
	VibeFunction()
	static std::vector<double> enumValues(std::string name);
};

template<class T>
bool VibeClassInfo::isReflectedSubclass() const
{
	for (const VibeClassInfo* c = this; c; c = c->superName ? VibeRegistry::find(c->superName) : nullptr)
	{
		if (c->isReflectedType<T>())
			return true;
		if (c->superType && *c->superType == typeid(T))
			return true;
	}
	return false;
}
