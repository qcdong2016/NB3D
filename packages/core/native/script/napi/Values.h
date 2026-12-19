#pragma once

#include <node_api.h>
#include <array>
#include <span>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace Napi {

inline void check(napi_status status)
{
	if (status != napi_ok)
		throw std::runtime_error("Node-API operation failed");
}

inline napi_value error(napi_env env, const char* message)
{
	bool pending = false;
	napi_is_exception_pending(env, &pending);
	if (!pending) napi_throw_error(env, nullptr, message);
	return nullptr;
}

inline thread_local unsigned callbackDepth = 0;

template<class F>
napi_value callback(napi_env env, F fn) noexcept
{
	struct Scope
	{
		Scope() { ++callbackDepth; }
		~Scope() { --callbackDepth; }
	} scope;
	try { return fn(); }
	catch (const std::runtime_error& ex) { return error(env, ex.what()); }
	catch (const std::exception& ex) { return error(env, ex.what()); }
	catch (...) { return error(env, "Unexpected native engine error"); }
}

struct Args
{
	napi_value self{};
	void* data{};
	// Indexed buffer access and other short calls need no argument heap allocation.
	std::array<napi_value, 4> local;
	std::vector<napi_value> overflow;
	std::span<napi_value> values;

	Args(const Args&) = delete;
	Args& operator=(const Args&) = delete;

	Args(napi_env env, napi_callback_info info)
	{
		size_t count = 0;
		check(napi_get_cb_info(env, info, &count, nullptr, &self, &data));
		if (count <= local.size()) values = {local.data(), count};
		else
		{
			overflow.resize(count);
			values = overflow;
		}
		if (count) check(napi_get_cb_info(env, info, &count, values.data(), nullptr, nullptr));
	}
};

inline napi_value undefined(napi_env env)
{
	napi_value value;
	check(napi_get_undefined(env, &value));
	return value;
}

inline napi_value null(napi_env env)
{
	napi_value value;
	check(napi_get_null(env, &value));
	return value;
}

inline napi_valuetype type(napi_env env, napi_value value)
{
	napi_valuetype result;
	check(napi_typeof(env, value, &result));
	return result;
}

inline napi_value object(napi_env env)
{
	napi_value value;
	check(napi_create_object(env, &value));
	return value;
}

inline napi_value array(napi_env env, size_t size)
{
	napi_value value;
	check(napi_create_array_with_length(env, size, &value));
	return value;
}

inline napi_value global(napi_env env)
{
	napi_value value;
	check(napi_get_global(env, &value));
	return value;
}

inline napi_value get(napi_env env, napi_value object, const char* name)
{
	napi_value value;
	check(napi_get_named_property(env, object, name, &value));
	return value;
}

inline napi_value at(napi_env env, napi_value array, uint32_t index)
{
	napi_value value;
	check(napi_get_element(env, array, index, &value));
	return value;
}

inline void set(napi_env env, napi_value object, const char* name, napi_value value)
{
	check(napi_set_named_property(env, object, name, value));
}

inline napi_value string(napi_env env, std::string_view text)
{
	napi_value value;
	check(napi_create_string_utf8(env, text.empty() ? "" : text.data(), text.size(), &value));
	return value;
}

inline std::string text(napi_env env, napi_value value)
{
	check(napi_coerce_to_string(env, value, &value));
	size_t length;
	check(napi_get_value_string_utf8(env, value, nullptr, 0, &length));
	std::string result(length, '\0');
	check(napi_get_value_string_utf8(env, value, result.data(), length + 1, &length));
	result.resize(length);
	return result;
}

inline napi_value number(napi_env env, double number)
{
	napi_value value;
	check(napi_create_double(env, number, &value));
	return value;
}

inline double numberValue(napi_env env, napi_value value)
{
	double result;
	check(napi_coerce_to_number(env, value, &value));
	check(napi_get_value_double(env, value, &result));
	return result;
}

inline int32_t integerValue(napi_env env, napi_value value)
{
	int32_t result;
	check(napi_coerce_to_number(env, value, &value));
	check(napi_get_value_int32(env, value, &result));
	return result;
}

inline napi_value boolean(napi_env env, bool boolean)
{
	napi_value value;
	check(napi_get_boolean(env, boolean, &value));
	return value;
}

inline bool truthy(napi_env env, napi_value value)
{
	bool result;
	check(napi_coerce_to_bool(env, value, &value));
	check(napi_get_value_bool(env, value, &result));
	return result;
}

inline napi_value typeError(napi_env env, const char* message)
{
	napi_throw_type_error(env, nullptr, message);
	return nullptr;
}

inline napi_value call(napi_env env, napi_value receiver, napi_value fn, size_t count, const napi_value* args)
{
	napi_value result;
	check(napi_call_function(env, receiver, fn, count, args, &result));
	return result;
}

inline napi_ref reference(napi_env env, napi_value value, uint32_t count = 1)
{
	napi_ref ref;
	check(napi_create_reference(env, value, count, &ref));
	return ref;
}

inline napi_value value(napi_env env, napi_ref ref)
{
	napi_value result;
	check(napi_get_reference_value(env, ref, &result));
	return result;
}

inline napi_value withPrototype(napi_env env, napi_value prototype)
{
	const auto ctor = get(env, global(env), "Object");
	return call(env, ctor, get(env, ctor, "create"), 1, &prototype);
}

}
