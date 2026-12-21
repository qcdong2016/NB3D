#pragma once
#include <cstddef>
#include <cstdint>
#include <type_traits>
#include <typeinfo>
#include <string>
#include <vector>
#include "Ptr.h"

#define NB3DClass(...)
#define NB3DStruct(...)
#define NB3DEnum(...)
#define NB3DFunction(...)
#define NB3DProperty(...)

#define NB3Dreflect_CAT_INNER(a, b) a##b
#define NB3Dreflect_CAT(a, b) NB3Dreflect_CAT_INNER(a, b)
#define NB3Dreflect_BODY_3(file, line) NB3Dreflect_CAT(NB3Dreflect_CAT(NB3Dreflect_, file), NB3Dreflect_CAT(_, NB3Dreflect_CAT(line, _GENERATED_BODY)))
#define NB3Dreflect_BODY_2(file, line) NB3Dreflect_BODY_3(file, line)
#define GENERATED_BODY() NB3Dreflect_BODY_2(NB3Dreflect_FILE_ID, __LINE__)

#include "Reflect.generated.h"

namespace NB3DProp {
constexpr uint32_t EditAnywhere = 1u << 0;
constexpr uint32_t VisibleAnywhere = 1u << 1;
constexpr uint32_t BlueprintReadWrite = 1u << 2;
constexpr uint32_t BlueprintReadOnly = 1u << 3;
}

struct NB3DMeta {
	const char* key;
	const char* value;
};

struct NB3DParam {
	const char* name;
	const char* type;
};

using NB3DInvoke = void (*)(void* self, void** args, void* ret);

struct NB3DFunction {
	const char* name;
	const char* displayName;
	const char* ret;
	const NB3DParam* params;
	int paramCount;
	const NB3DMeta* script;
	int scriptCount;
	const NB3DMeta* meta;
	int metaCount;
	const NB3DMeta* editor;
	int editorCount;
	NB3DInvoke invoke;
};

class NB3DClassInfo;

struct NB3DProperty {
	static constexpr size_t AccessorOffset = size_t(-1);
	const char* name;
	const char* type;
	const char* displayName;
	uint32_t flags;
	const NB3DMeta* meta;
	int metaCount;
	size_t offset;
	int count;
	NB3DClassInfo* (*typeClass)();
	void (*get)(void* self, void* value);
	void (*set)(void* self, const void* value);
};

struct NB3DEnum {
	const char* name;
	const char* const* names;
	const int* values;
	int count;
	int size;
};

template<class T, class M>
size_t NB3DMemberOffset(M T::* member)
{
	alignas(T) unsigned char storage[sizeof(T)];
	auto* obj = reinterpret_cast<T*>(storage);
	return (size_t)(reinterpret_cast<const char*>(&(obj->*member)) - reinterpret_cast<const char*>(obj));
}

NB3DClass({ Constructible: false })
class NB3DClassInfo : public RefCounted
{
	GENERATED_BODY()
public:
	NB3DClassInfo(const char* name, const char* superName, const NB3DFunction* functions, int functionCount,
		const NB3DProperty* properties, int propertyCount, const NB3DMeta* meta, int metaCount,
		const std::type_info* type, const std::type_info* superType, SharedPtr<RefCounted> (*create)());
	const char* name;
	const char* superName;
	const NB3DFunction* functions;
	int functionCount;
	const NB3DProperty* properties;
	int propertyCount;
	const NB3DMeta* meta;
	int metaCount;
	const std::type_info* type;
	const std::type_info* superType;
	SharedPtr<RefCounted> (*create)();

	NB3DProperty({ Name: "name", Type: "std::string", GetCall: "std::string(self->name)", ScriptOnly: true });
	NB3DProperty({ Name: "superName", Type: "std::string", GetCall: "std::string(self->superName ? self->superName : \"\")", ScriptOnly: true });
	NB3DProperty({ Name: "propertyCount", Type: "int", GetCall: "self->propertyCount", ScriptOnly: true });
	NB3DProperty({ Name: "editorComponent", Type: "bool", Get: "editorComponent", ScriptOnly: true });
	bool editorComponent() const;
	NB3DFunction()
	std::string propertyName(int index) const;
	NB3DFunction()
	std::string propertyType(int index) const;
	NB3DFunction()
	int propertyFlags(int index) const;
	NB3DFunction()
	NB3DClassInfo* propertyTypeClass(int index) const;
	NB3DFunction()
	std::string propertyMeta(int index, std::string key) const;
	NB3DFunction()
	std::string classMeta(std::string key) const;

	template<class T>
	bool isReflectedType() const
	{
		return type && *type == typeid(T);
	}

	template<class T>
	bool isReflectedSubclass() const;
	const NB3DFunction* findFunction(const char* name) const;
};

NB3DClass()
class NB3DRegistry
{
	GENERATED_BODY()
public:
	static void add(NB3DClassInfo* c);
	static void addEnum(const NB3DEnum* e);
	static NB3DClassInfo* find(const char* name);
	NB3DFunction()
	static NB3DClassInfo* find(std::string name);
	static const NB3DClassInfo* find(const std::type_info& type);
	static const NB3DEnum* findEnum(const char* name);
	NB3DFunction()
	static int count();
	NB3DFunction()
	static NB3DClassInfo* at(int i);
	NB3DFunction()
	static std::vector<std::string> enumNames(std::string name);
	NB3DFunction()
	static std::vector<double> enumValues(std::string name);
};

template<class T>
bool NB3DClassInfo::isReflectedSubclass() const
{
	for (const NB3DClassInfo* c = this; c; c = c->superName ? NB3DRegistry::find(c->superName) : nullptr)
	{
		if (c->isReflectedType<T>())
			return true;
		if (c->superType && *c->superType == typeid(T))
			return true;
	}
	return false;
}
