#pragma once

#include "Buffer.h"
#include "NumericArray.h"
#include "Camera.h"
#include "Node.h"
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <optional>
#include <span>
#include <stdexcept>
#include <string>
#include <string_view>
#include <type_traits>
#include <typeinfo>
#include <utility>
#include <vector>

struct Box
{
	void* ptr = nullptr;
	virtual const std::type_info& type() const = 0;
	virtual void retain() = 0;
	virtual void release() = 0;
	virtual ~Box() = default;
};

template<class T>
struct RefBox : Box
{
	const std::type_info& type() const override { return typeid(T); }
	void retain() override { static_cast<T*>(ptr)->addRef(); }
	void release() override { static_cast<T*>(ptr)->releaseRef(); }
};

template<class T>
struct ValueBox : Box
{
	const std::type_info& type() const override { return typeid(T); }
	void retain() override {}
	void release() override { delete static_cast<T*>(ptr); }
};

template<class T>
struct HeapBox : Box
{
	const std::type_info& type() const override { return typeid(T); }
	void retain() override {}
	void release() override { delete static_cast<T*>(ptr); }
};

template<class T>
struct KeepBox : Box
{
	const std::type_info& type() const override { return typeid(T); }
	void retain() override {}
	void release() override {}
};

inline bool boxIs(const Box* b, const std::type_info& type)
{
	return b && b->type() == type;
}


void freeBox(Box* b);
Box* bindWrap(void* ptr, const std::type_info& type);
bool bindDerives(const std::type_info& type, const std::type_info& base);
struct NB3DClassInfo;
const NB3DClassInfo* bindClass(int index);
const std::type_info& bindReflectedType(const NB3DClassInfo* cls, const std::type_info& fallback);

// Base-typed accessors and arrays must expose the same script prototype as the actual object.
struct BorrowedObject
{
	void* ptr;
	const std::type_info& type;
};

template<class T>
BorrowedObject borrowedObject(T* value)
{
	if constexpr (requires { value->getClass(); })
	{
		if (value && typeid(*value) != typeid(T))
			return {value, bindReflectedType(value->getClass(), typeid(T))};
	}
	return {value, typeid(T)};
}

struct BindError : std::runtime_error
{
	using std::runtime_error::runtime_error;
};

[[noreturn]] inline void bindFail(const char* msg)
{
	throw BindError(msg);
}

enum class ArgKind : uint8_t
{
	None,
	Nil,
	Bool,
	Num,
	Str,
	Func,
	Arr,
	Box
};

class ScriptVM
{
public:
	virtual ~ScriptVM() = default;

	virtual int argCount() = 0;
	virtual int argInt(int i) = 0;
	virtual double argNum(int i) = 0;
	virtual bool argBool(int i) = 0;
	virtual std::string argStr(int i) = 0;
	virtual std::string argDump(int i) = 0;
	virtual Box* argBox(int i) = 0;
	virtual bool argIsFunc(int i) = 0;
	virtual ArgKind argKind(int i) = 0;
	virtual void* pinFunc(int i) = 0;
	virtual void unpinFunc(void* fn) = 0;
	virtual int argType(int i) = 0;
	virtual Float32Array argFloat32Array(int i) = 0;
	virtual Int32Array argInt32Array(int i) = 0;
	virtual Uint8Array argUint8Array(int i) = 0;
	virtual Uint32Array argUint32Array(int i) = 0;
	virtual void retArray(const Float32Array& array) = 0;
	virtual void retArray(const Int32Array& array) = 0;
	virtual void retArray(const Uint8Array& array) = 0;
	virtual void retArray(const Uint32Array& array) = 0;
	virtual int argLen(int i) = 0;
	virtual Box* argAtBox(int i, int index) = 0;
	virtual bool argAtNil(int i, int index) = 0;
	virtual int argAtInt(int i, int index) = 0;
	virtual double argAtNum(int i, int index) = 0;
	virtual std::string argAtFieldStr(int i, int index, const char* field) = 0;
	virtual int argAtFieldInt(int i, int index, const char* field) = 0;

	virtual void retNil() = 0;
	virtual void retBool(bool v) = 0;
	virtual void retInt(int v) = 0;
	virtual void retNum(double v) = 0;
	virtual void retStr(std::string_view v) = 0;
	virtual void retBox(void* ptr, bool owned, const std::type_info& type) = 0;
	virtual void retBoxes(std::span<const BorrowedObject> values) = 0;
	virtual void retBytes(std::span<const uint8_t> bytes) = 0;
	virtual void retNums(const double* v, int n) = 0;
	virtual void retStrs(const std::string* v, int n) = 0;
	virtual void retPair(const char* a, int av, const char* b, int bv) = 0;

};

template<class T> inline constexpr bool pointerArray = false;
template<class T> inline constexpr bool pointerArray<std::vector<T*>> = true;

class Call
{
public:
	ScriptVM* vm = nullptr;
	Box* wrap = nullptr;

	template<class T> static void propertyChanged(T* object, const char* name)
	{
		if constexpr (std::is_base_of_v<Component, T>)
			if (object) object->propertyChanged(name);
	}

	int n() const { return vm->argCount(); }
	int i32(int i) const { return vm->argInt(i); }
	double f64(int i) const { return vm->argNum(i); }
	bool boolean(int i) const { return vm->argBool(i); }
	std::string str(int i) const { return vm->argStr(i); }
	Box* box(int i) const { return vm->argBox(i); }
	int typeArg(int i) const { return vm->argType(i); }
	const NB3DClassInfo* typeClass(int i) const { return bindClass(vm->argType(i)); }

	void box(void* p, const std::type_info& type)
	{
		if (!p)
			nil();
		else
			vm->retBox(p, false, type);
	}

	void nil() { vm->retNil(); }
	void set(bool v) { vm->retBool(v); }
	void set(int v) { vm->retInt(v); }
	template<class T> requires std::is_enum_v<T>
	void set(T v) { vm->retInt(static_cast<int>(v)); }
	void set(float v) { vm->retNum(v); }
	void set(double v) { vm->retNum(v); }
	void set(uint64_t v) { vm->retNum(static_cast<double>(v)); }
	void set(std::string_view v) { vm->retStr(v); }
	void set(const std::string& v) { vm->retStr(v); }
	template<class T>
	std::enable_if_t<std::is_base_of_v<RefCounted, T>, void> set(T* p)
	{
		if (!p)
			nil();
		else
			vm->retBox(p, false, borrowedObject(p).type);
	}
	template<class T>
	std::enable_if_t<std::is_base_of_v<RefCounted, T>, void> set(const SharedPtr<T>& p) { set(p.get()); }
	void set(Node* p)
	{
		if (!p)
			nil();
		else
			vm->retBox(p, false, typeid(Node));
	}
	void set(Camera* p)
	{
		if (!p)
			nil();
		else
			vm->retBox(p, false, typeid(Camera));
	}
	template<class T>
	std::enable_if_t<std::is_same_v<T, Vector2> || std::is_same_v<T, Vector3> || std::is_same_v<T, Vector4> || std::is_same_v<T, Color> || std::is_same_v<T, Matrix> || std::is_same_v<T, AABB>, void>
	set(const T& v)
	{
		vm->retBox(new T(v), true, typeid(T));
	}
	template<class T>
	void set(const NumericArray<T>& array) { vm->retArray(array); }
	void set(std::span<const uint8_t> bytes) { vm->retBytes(bytes); }
	void set(const std::vector<double>& xs)
	{
		if (xs.empty())
			vm->retNums(nullptr, 0);
		else
			vm->retNums(xs.data(), static_cast<int>(xs.size()));
	}
	void set(const std::vector<std::string>& xs)
	{
		if (xs.empty())
			vm->retStrs(nullptr, 0);
		else
			vm->retStrs(xs.data(), static_cast<int>(xs.size()));
	}
	template<class T>
	void set(const std::vector<T*>& values)
	{
		std::vector<BorrowedObject> objects;
		objects.reserve(values.size());
		for (auto* value : values) objects.push_back(borrowedObject(value));
		vm->retBoxes(objects);
	}
	void set(std::pair<int, int> v, const char* a, const char* b)
	{
		vm->retPair(a, v.first, b, v.second);
	}
	void set(const std::optional<std::pair<int, int>>& v, const char* a, const char* b)
	{
		if (!v)
			nil();
		else
			set(*v, a, b);
	}

	template <typename T>
	static T cast(Box* b)
	{
		static_assert(std::is_pointer_v<T>);
		using U = std::remove_pointer_t<T>;
		if (!b || !b->ptr)
			return nullptr;
		{
			if (!b->ptr)
				return nullptr;
			if (b->type() == typeid(U) || bindDerives(b->type(), typeid(U)))
				return static_cast<T>(b->ptr);
			return nullptr;
		}
	}

	template <typename T>
	T self() const
	{
		T v = cast<T>(wrap);
		if (!v)
			bindFail("bad self");
		return v;
	}

	template <typename T>
	T self(std::nullptr_t) const
	{
		return cast<T>(wrap);
	}

	template <typename T>
	T get(int i) const
	{
		if constexpr (std::is_same_v<T, Float32Array>) return vm->argFloat32Array(i);
		else if constexpr (std::is_same_v<T, Int32Array>) return vm->argInt32Array(i);
		else if constexpr (std::is_same_v<T, Uint8Array>) return vm->argUint8Array(i);
		else if constexpr (std::is_same_v<T, Uint32Array>) return vm->argUint32Array(i);
		else if constexpr (std::is_same_v<T, bool>)
		{
			if (n() <= i)
				bindFail("missing arg");
			ArgKind k = vm->argKind(i);
			if (k != ArgKind::Bool && k != ArgKind::Num)
				bindFail("bad arg");
			return k == ArgKind::Bool ? boolean(i) : f64(i) != 0;
		}
		else if constexpr (std::is_same_v<T, int>)
		{
			if (n() <= i || vm->argKind(i) != ArgKind::Num)
				bindFail("bad arg");
			return i32(i);
		}
		else if constexpr (std::is_same_v<T, float>)
		{
			if (n() <= i || vm->argKind(i) != ArgKind::Num)
				bindFail("bad arg");
			return static_cast<float>(f64(i));
		}
		else if constexpr (std::is_same_v<T, double>)
		{
			if (n() <= i || vm->argKind(i) != ArgKind::Num)
				bindFail("bad arg");
			return f64(i);
		}
		else if constexpr (std::is_same_v<T, uint64_t>)
		{
			if (n() <= i || vm->argKind(i) != ArgKind::Num)
				bindFail("bad arg");
			return static_cast<uint64_t>(f64(i));
		}
		else if constexpr (std::is_same_v<T, unsigned>)
		{
			if (n() <= i || vm->argKind(i) != ArgKind::Num)
				bindFail("bad arg");
			return static_cast<unsigned>(f64(i));
		}
		else if constexpr (std::is_enum_v<T>)
		{
			if (n() <= i || vm->argKind(i) != ArgKind::Num)
				bindFail("bad arg");
			using Underlying = std::underlying_type_t<T>;
			return static_cast<T>(static_cast<Underlying>(f64(i)));
		}
		else if constexpr (std::is_same_v<T, std::string>)
		{
			if (n() <= i || vm->argKind(i) != ArgKind::Str)
				bindFail("bad arg");
			return str(i);
		}
		else if constexpr (std::is_same_v<T, void*>)
		{
			if (n() <= i || !vm->argIsFunc(i))
				bindFail("bad arg");
			T v = vm->pinFunc(i);
			if (!v)
				bindFail("bad arg");
			return v;
		}
		else if constexpr (std::is_pointer_v<T>)
		{
			if (n() <= i || vm->argKind(i) != ArgKind::Box)
				bindFail("bad arg");
			T v = cast<T>(box(i));
			if (!v)
				bindFail("bad arg");
			return v;
		}
		else if constexpr (std::is_same_v<T, Vector2> || std::is_same_v<T, Vector3> || std::is_same_v<T, Vector4> || std::is_same_v<T, Color> || std::is_same_v<T, Matrix> || std::is_same_v<T, AABB>)
		{
			if (n() <= i || vm->argKind(i) != ArgKind::Box)
				bindFail("bad arg");
			T* p = cast<T*>(box(i));
			if (!p)
				bindFail("bad arg");
			return *p;
		}
		else if constexpr (pointerArray<T>)
		{
			if (vm->argKind(i) != ArgKind::Arr)
				bindFail("expected an array of engine objects");
			T values;
			const int count = vm->argLen(i);
			values.reserve(static_cast<size_t>(count));
			for (int index = 0; index < count; ++index)
			{
				auto value = cast<typename T::value_type>(vm->argAtBox(i, index));
				if (!value && !vm->argAtNil(i, index))
					bindFail("invalid engine object in array");
				values.push_back(value);
			}
			return values;
		}
		else if constexpr (std::is_same_v<T, std::vector<double>>)
		{
			if (n() <= i || vm->argKind(i) != ArgKind::Arr)
				bindFail("bad arg");
			const int len = vm->argLen(i);
			T out(static_cast<size_t>(len < 0 ? 0 : len));
			for (int j = 0; j < len; ++j)
				out[static_cast<size_t>(j)] = vm->argAtNum(i, j);
			return out;
		}
		else if constexpr (std::is_same_v<T, std::vector<int>>)
		{
			if (n() <= i || vm->argKind(i) != ArgKind::Arr)
				bindFail("bad arg");
			int len = vm->argLen(i);
			if (len < 0)
				len = 0;
			T out(static_cast<size_t>(len));
			for (int j = 0; j < len; ++j)
				out[static_cast<size_t>(j)] = vm->argAtInt(i, j);
			return out;
		}
		else
		{
			static_assert(sizeof(T) == 0, "unsupported get");
		}
	}

	template <typename T>
	T get(int i, T def) const
	{
		if (n() <= i)
			return def;
		return get<T>(i);
	}

	template <typename T>
	T get(int i, std::nullptr_t) const
	{
		static_assert(std::is_pointer_v<T>);
		if (n() <= i || vm->argKind(i) == ArgKind::Nil)
			return nullptr;
		return get<T>(i);
	}

	std::vector<std::string> args() const;
};


using BindFn = void (*)(Call&);

struct FnDef
{
	const char* name;
	BindFn fn;
	bool isStatic = false;
};

struct PropDef
{
	const char* name;
	BindFn get;
	BindFn set;
};
