#pragma once

#include "Vm.h"
#include <type_traits>
#include <utility>
#include <vector>

inline void pushEmit(std::vector<EmitArg>& v, bool x)
{
	EmitArg a;
	a.kind = EmitArg::Bool;
	a.b = x;
	v.push_back(a);
}

inline void pushEmit(std::vector<EmitArg>& v, const char* x)
{
	EmitArg a;
	a.kind = EmitArg::Str;
	a.s = x ? x : "";
	v.push_back(a);
}

inline void pushEmit(std::vector<EmitArg>& v, char* x)
{
	pushEmit(v, static_cast<const char*>(x));
}

template <typename T>
std::enable_if_t<std::is_integral_v<T> && !std::is_same_v<T, bool>> pushEmit(std::vector<EmitArg>& v, T x)
{
	EmitArg a;
	a.kind = EmitArg::Int;
	a.i = static_cast<int64_t>(x);
	v.push_back(a);
}

template <typename T>
std::enable_if_t<std::is_floating_point_v<T>> pushEmit(std::vector<EmitArg>& v, T x)
{
	EmitArg a;
	a.kind = EmitArg::Num;
	a.d = static_cast<double>(x);
	v.push_back(a);
}

template <typename R = void, typename... Args>
std::enable_if_t<std::is_void_v<R>> emit(const char* name, Args... args)
{
	ScriptVM* vm = ScriptVM::get();
	if (!vm)
		return;
	std::vector<EmitArg> list;
	list.reserve(sizeof...(Args));
	(pushEmit(list, args), ...);
	vm->callEmit(name, list.data(), static_cast<int>(list.size()), nullptr, nullptr);
}

template <typename R = void, typename... Args>
std::enable_if_t<std::is_same_v<R, bool>, bool> emit(const char* name, Args... args)
{
	ScriptVM* vm = ScriptVM::get();
	if (!vm)
		return false;
	std::vector<EmitArg> list;
	list.reserve(sizeof...(Args));
	(pushEmit(list, args), ...);
	bool out = false;
	vm->callEmit(name, list.data(), static_cast<int>(list.size()), &out, nullptr);
	return out;
}

template <typename R = void, typename... Args>
std::enable_if_t<std::is_same_v<R, std::string>, std::string> emit(const char* name, Args... args)
{
	ScriptVM* vm = ScriptVM::get();
	if (!vm)
		return {};
	std::vector<EmitArg> list;
	list.reserve(sizeof...(Args));
	(pushEmit(list, args), ...);
	std::string out;
	vm->callEmit(name, list.data(), static_cast<int>(list.size()), nullptr, &out);
	return out;
}
