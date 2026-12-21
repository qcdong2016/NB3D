#pragma once
#include <tiny_gltf.h>
#include <cmath>
#include <cstring>
#include <limits>
#include <stdexcept>

namespace NB3DGltf
{
inline void require(bool valid, const char* message)
{
	if (!valid) throw std::runtime_error(message);
}

template<class T>
const T& at(const std::vector<T>& values, int index)
{
	require(index >= 0 && size_t(index) < values.size(), "glTF index is out of range");
	return values[index];
}

inline const unsigned char* span(const tinygltf::Model& model, int index, size_t offset,
	size_t count, size_t stride, size_t width)
{
	const auto& view = at(model.bufferViews, index);
	const auto& data = at(model.buffers, view.buffer).data;
	require(view.byteOffset <= data.size() && view.byteLength <= data.size() - view.byteOffset &&
		offset <= view.byteLength && width <= view.byteLength - offset && count &&
		stride >= width && count - 1 <= (view.byteLength - offset - width) / stride,
		"glTF accessor exceeds its buffer view");
	return data.data() + view.byteOffset + offset;
}

template<class T>
T read(const unsigned char* bytes)
{
	T value;
	std::memcpy(&value, bytes, sizeof(value));
	return value;
}

inline double component(const unsigned char* bytes, int type, bool normalized)
{
	switch (type)
	{
	case TINYGLTF_COMPONENT_TYPE_FLOAT: return read<float>(bytes);
	case TINYGLTF_COMPONENT_TYPE_BYTE: return normalized ? std::max(-1., read<int8_t>(bytes) / 127.) : read<int8_t>(bytes);
	case TINYGLTF_COMPONENT_TYPE_UNSIGNED_BYTE: return normalized ? read<uint8_t>(bytes) / 255. : read<uint8_t>(bytes);
	case TINYGLTF_COMPONENT_TYPE_SHORT: return normalized ? std::max(-1., read<int16_t>(bytes) / 32767.) : read<int16_t>(bytes);
	case TINYGLTF_COMPONENT_TYPE_UNSIGNED_SHORT: return normalized ? read<uint16_t>(bytes) / 65535. : read<uint16_t>(bytes);
	case TINYGLTF_COMPONENT_TYPE_UNSIGNED_INT: return read<uint32_t>(bytes);
	default: throw std::runtime_error("Unsupported glTF accessor component type");
	}
}

struct Accessor
{
	size_t count;
	size_t width;
	std::vector<double> values;
	const double* operator[](size_t i) const { return values.data() + i * width; }
};

inline Accessor accessor(const tinygltf::Model& model, int index)
{
	const auto& a = at(model.accessors, index);
	const int width = tinygltf::GetNumComponentsInType(a.type);
	const int bytes = tinygltf::GetComponentSizeInBytes(a.componentType);
	require(width > 0 && bytes > 0 && a.count > 0 && a.count <= 16000000u / size_t(width),
		"Invalid or oversized glTF accessor");
	const size_t itemBytes = size_t(width) * bytes;
	Accessor result{ a.count, size_t(width), std::vector<double>(a.count * width) };
	auto copy = [&](size_t item, const unsigned char* data) {
		for (int c = 0; c < width; ++c)
		{
			const double value = component(data + c * bytes, a.componentType, a.normalized);
			require(std::isfinite(value), "Non-finite glTF accessor value");
			result.values[item * width + c] = value;
		}
	};
	if (a.bufferView >= 0)
	{
		const auto& view = at(model.bufferViews, a.bufferView);
		const auto stride = view.byteStride ? view.byteStride : itemBytes;
		const auto* data = span(model, a.bufferView, a.byteOffset, a.count, stride, itemBytes);
		for (size_t i = 0; i < a.count; ++i) copy(i, data + i * stride);
	}
	if (a.sparse.isSparse)
	{
		const auto& sparse = a.sparse;
		const int type = sparse.indices.componentType;
		require(sparse.count > 0 && size_t(sparse.count) <= a.count &&
			(type == TINYGLTF_COMPONENT_TYPE_UNSIGNED_BYTE || type == TINYGLTF_COMPONENT_TYPE_UNSIGNED_SHORT ||
			 type == TINYGLTF_COMPONENT_TYPE_UNSIGNED_INT), "Invalid glTF sparse accessor");
		const size_t step = tinygltf::GetComponentSizeInBytes(type);
		const auto* indices = span(model, sparse.indices.bufferView, sparse.indices.byteOffset, sparse.count, step, step);
		const auto* values = span(model, sparse.values.bufferView, sparse.values.byteOffset, sparse.count, itemBytes, itemBytes);
		size_t previous = 0;
		for (int i = 0; i < sparse.count; ++i)
		{
			const auto item = size_t(component(indices + i * step, type, false));
			require(item < a.count && (!i || item > previous), "Invalid glTF sparse index");
			copy(item, values + i * itemBytes);
			previous = item;
		}
	}
	return result;
}
}
