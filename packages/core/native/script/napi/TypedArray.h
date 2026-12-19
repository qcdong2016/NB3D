#pragma once
#include "NumericArray.h"
#include "Values.h"
#include <type_traits>

namespace Napi {

// The JS reference belongs to the native property. The external ArrayBuffer's
// finalizer owns only the allocation, never the property or its JS reference.
template<class T>
class TypedArray final : public NumericArray<T>::ScriptView
{
	using Array = NumericArray<T>;
	static constexpr auto format = [] {
		if constexpr (std::is_same_v<T, float>) return std::pair{napi_float32_array, "Expected Float32Array"};
		else if constexpr (std::is_same_v<T, int32_t>) return std::pair{napi_int32_array, "Expected Int32Array"};
		else if constexpr (std::is_same_v<T, uint8_t>) return std::pair{napi_uint8_array, "Expected Uint8Array"};
		else if constexpr (std::is_same_v<T, uint32_t>) return std::pair{napi_uint32_array, "Expected Uint32Array"};
	}();
	napi_env env;
	napi_ref ref;

	static std::span<T> elements(napi_env env, napi_value value)
	{
		bool typed = false;
		check(napi_is_typedarray(env, value, &typed));
		napi_typedarray_type type{};
		size_t count{}, offset{};
		void* ptr{};
		napi_value buffer{};
		if (!typed || napi_get_typedarray_info(env, value, &type, &count, &ptr, &buffer, &offset) != napi_ok || type != format.first)
			throw std::runtime_error(format.second);
		bool plain = false;
		check(napi_is_arraybuffer(env, buffer, &plain));
		if (!plain) throw std::runtime_error("Expected an ArrayBuffer without concurrent writers");
		if (!count) return {};
		if (!ptr) throw std::runtime_error("Typed array storage unavailable");
		return {static_cast<T*>(ptr), count};
	}

	static napi_value external(napi_env env, const Array& array)
	{
		const auto data = array.values();
		napi_value buffer, view;
		if (data.empty())
		{
			void* unused;
			check(napi_create_arraybuffer(env, 0, &unused, &buffer));
		}
		else
		{
			auto lease = std::make_unique<std::shared_ptr<T[]>>(array.allocation());
			check(napi_create_external_arraybuffer(env, data.data(), data.size_bytes(),
				[](napi_env, void*, void* hint) { delete static_cast<std::shared_ptr<T[]>*>(hint); },
				lease.get(), &buffer));
			lease.release();
		}
		check(napi_create_typedarray(env, format.first, data.size(), buffer, 0, &view));
		return view;
	}

public:
	TypedArray(napi_env env, napi_value value) : env(env), ref(reference(env, value)) {}
	~TypedArray() override { napi_delete_reference(env, ref); }

	std::span<T> values() const override { return elements(env, value(env, ref)); }

	static Array fromJS(napi_env env, napi_value input)
	{
		elements(env, input);
		return Array(std::make_unique<TypedArray>(env, input));
	}

	static napi_value toJS(napi_env env, const Array& array)
	{
		auto& script = array.scriptView();
		if (!script)
			script = std::make_unique<TypedArray>(env, external(env, array));
		auto& view = static_cast<TypedArray&>(*script);
		if (view.env != env) throw std::runtime_error("Typed array belongs to another runtime");
		return value(env, view.ref);
	}
};

}
