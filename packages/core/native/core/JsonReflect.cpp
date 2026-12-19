#include "JsonReflect.h"
#include "NumericArray.h"
#include "GpuObjects.h"
#include "ResourceCache.h"
#include "math_types.hpp"
#include <cmath>
#include <cstring>
#include <limits>
#include <string>
#include <stdexcept>

nlohmann::json VibeJson::properties(const void* obj, const VibeClassInfo* cls)
{
	const auto* super = cls->superName ? VibeRegistry::find(cls->superName) : nullptr;
	auto json = super ? properties(obj, super) : nlohmann::json::object();
	for (int i = 0; i < cls->propertyCount; i++)
	{
		const auto& p = cls->properties[i];
		// Scene serialization handles reflected object references as asset or node IDs.
		const std::string_view type(p.type);
		if (p.offset == VibeProperty::AccessorOffset || type.ends_with("*") ||
			type.starts_with("WeakPtr<") || type.starts_with("std::vector<"))
			continue;
		const void* addr = static_cast<const char*>(obj) + p.offset;
		if (type == "Float32Array")
			json[p.name] = static_cast<const Float32Array*>(addr)->values();
		else if (type == "Int32Array")
			json[p.name] = static_cast<const Int32Array*>(addr)->values();
		else if (type == "Uint8Array")
			json[p.name] = static_cast<const Uint8Array*>(addr)->values();
		else if (type == "Uint32Array")
			json[p.name] = static_cast<const Uint32Array*>(addr)->values();
		else if (type.starts_with("SharedPtr<")) continue;
		else if (std::strcmp(p.type, "float") == 0)
		{
			const auto* values = static_cast<const float*>(addr);
			if (p.count <= 1) json[p.name] = values[0];
			else json[p.name] = std::vector<float>(values, values + p.count);
		}
		else if (type == "int" && p.count <= 1)
			json[p.name] = *static_cast<const int*>(addr);
		else if (std::strcmp(p.type, "bool") == 0)
			json[p.name] = *static_cast<const bool*>(addr);
		else if (type == "Vector2")
		{
			const auto& value = *static_cast<const Vector2*>(addr);
			json[p.name] = {value.x, value.y};
		}
		else if (type == "Vector3")
		{
			const auto& value = *static_cast<const Vector3*>(addr);
			json[p.name] = {value.x, value.y, value.z};
		}
		else if (type == "Vector4")
		{
			const auto& value = *static_cast<const Vector4*>(addr);
			json[p.name] = {value.x, value.y, value.z, value.w};
		}
		else if (std::strcmp(p.type, "Color") == 0)
		{
			const auto& color = *static_cast<const Color*>(addr);
			json[p.name] = {color.r, color.g, color.b, color.a};
		}
		else
			throw std::runtime_error(std::string("Unsupported reflected property: ") + p.name);
	}
	return json;
}

static void writeSized(void* addr, int size, int value)
{
	if (size == 1)
		*static_cast<uint8_t*>(addr) = (uint8_t)value;
	else if (size == 2)
		*static_cast<uint16_t*>(addr) = (uint16_t)value;
	else if (size == 8)
		*static_cast<uint64_t*>(addr) = (uint64_t)value;
	else
		*static_cast<uint32_t*>(addr) = (uint32_t)value;
}

template<class Array>
static bool loadArray(void* addr, const nlohmann::json& json)
{
	if (!json.is_array() || json.size() > INT32_MAX) return false;
	Array array(json.size());
	using T = typename Array::Element;
	auto data = array.values();
	size_t i = 0;
	for (const auto& item : json)
	{
		if (!item.is_number()) return false;
		const double v = item.get<double>();
		if (!(v >= std::numeric_limits<T>::lowest() && v <= std::numeric_limits<T>::max())) return false;
		if constexpr (std::is_integral_v<T>)
			if (v != std::trunc(v)) return false;
		data[i++] = T(v);
	}
	*static_cast<Array*>(addr) = std::move(array);
	return true;
}

static bool Apply(void* obj, const VibeProperty& p, const nlohmann::json& j, SDL_GPUDevice* device)
{
	void* addr = static_cast<char*>(obj) + p.offset;
	if (const VibeEnum* e = VibeRegistry::findEnum(p.type))
	{
		int v = 0;
		bool ok = false;
		if (j.is_string())
		{
			const std::string s = j.get<std::string>();
			for (int i = 0; i < e->count; i++)
			{
				if (e->names[i] && std::strcmp(e->names[i], s.c_str()) == 0)
				{
					v = e->values[i];
					ok = true;
					break;
				}
			}
		}
		else if (j.is_number_integer())
		{
			v = j.get<int>();
			ok = true;
		}
		if (!ok)
			return false;
		writeSized(addr, e->size, v);
		return true;
	}
	if (std::strcmp(p.type, "Vector3") == 0)
	{
		auto* f = static_cast<float*>(addr);
		if (j.is_array())
		{
			int n = 3 < (int)j.size() ? 3 : (int)j.size();
			for (int i = 0; i < n; i++)
			{
				if (!j[i].is_number())
					return false;
				f[i] = j[i].get<float>();
			}
			return true;
		}
		if (!j.is_object())
			return false;
		const char* keys[] = { "x", "y", "z" };
		for (int i = 0; i < 3; i++)
		{
			if (!j.contains(keys[i]))
				continue;
			if (!j[keys[i]].is_number())
				return false;
			f[i] = j[keys[i]].get<float>();
		}
		return true;
	}
	if (std::strcmp(p.type, "Color") == 0)
	{
		auto* f = static_cast<float*>(addr);
		if (j.is_array())
		{
			int n = 4 < (int)j.size() ? 4 : (int)j.size();
			for (int i = 0; i < n; i++)
			{
				if (!j[i].is_number())
					return false;
				f[i] = j[i].get<float>();
			}
			return true;
		}
		if (!j.is_object())
			return false;
		const char* keys[] = { "r", "g", "b", "a" };
		for (int i = 0; i < 4; i++)
		{
			if (!j.contains(keys[i]))
				continue;
			if (!j[keys[i]].is_number())
				return false;
			f[i] = j[keys[i]].get<float>();
		}
		return true;
	}
	if (std::strcmp(p.type, "float") == 0)
	{
		auto* f = static_cast<float*>(addr);
		if (p.count <= 1)
		{
			if (!j.is_number())
				return false;
			f[0] = j.get<float>();
			return true;
		}
		if (!j.is_array())
			return false;
		int n = p.count < (int)j.size() ? p.count : (int)j.size();
		for (int i = 0; i < n; i++)
		{
			if (!j[i].is_number())
				return false;
			f[i] = j[i].get<float>();
		}
		return true;
	}
	if (std::strcmp(p.type, "int") == 0 && p.count <= 1)
	{
		if (!j.is_number_integer() || j < std::numeric_limits<int>::min() || j > std::numeric_limits<int>::max())
			return false;
		*static_cast<int*>(addr) = j.get<int>();
		return true;
	}
	if (std::strcmp(p.type, "bool") == 0)
	{
		if (j.is_boolean())
			*static_cast<bool*>(addr) = j.get<bool>();
		else if (j.is_number())
			*static_cast<bool*>(addr) = j.get<int>() != 0;
		else
			return false;
		return true;
	}
	if (std::string_view(p.type) == "Float32Array") return loadArray<Float32Array>(addr, j);
	if (std::string_view(p.type) == "Int32Array") return loadArray<Int32Array>(addr, j);
	if (std::string_view(p.type) == "Uint8Array") return loadArray<Uint8Array>(addr, j);
	if (std::string_view(p.type) == "Uint32Array") return loadArray<Uint32Array>(addr, j);
	const auto* typeClass = p.typeClass ? p.typeClass() : nullptr;
	if (typeClass && typeClass->isReflectedSubclass<Resource>())
	{
		auto* slot = static_cast<SharedPtr<Resource>*>(addr);
		if (j.is_null() || (j.is_string() && j.get<std::string>().empty()))
		{
			*slot = nullptr;
			return true;
		}
		if (!j.is_string() || !typeClass->type)
			return false;
		SharedPtr<Resource> res = ResourceCache::get().load(*typeClass->type, j.get<std::string>());
		if (!res)
		{
			*slot = nullptr;
			return false;
		}
		*slot = res;
		return true;
	}
	return false;
}

bool VibeJson::load(void* obj, const VibeClassInfo* cls, const nlohmann::json& j, SDL_GPUDevice* device)
{
	if (!obj || !cls || !j.is_object())
		return false;
	bool ok = true;
	if (cls->superName)
	{
		if (const VibeClassInfo* super = VibeRegistry::find(cls->superName))
			ok = load(obj, super, j, device) && ok;
	}
	for (int i = 0; i < cls->propertyCount; i++)
	{
		const VibeProperty& p = cls->properties[i];
		if (p.offset == VibeProperty::AccessorOffset || !p.name || !j.contains(p.name))
			continue;
		ok = Apply(obj, p, j.at(p.name), device) && ok;
	}
	return ok;
}

bool VibeJson::load(void* obj, const VibeClassInfo* cls, std::string_view text, SDL_GPUDevice* device)
{
	try
	{
		return load(obj, cls, nlohmann::json::parse(text.begin(), text.end()), device);
	}
	catch (...)
	{
		return false;
	}
}
