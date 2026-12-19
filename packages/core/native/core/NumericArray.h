#pragma once
#include <cstddef>
#include <cstdint>
#include <memory>
#include <span>
#include <utility>
#include <vector>

// Copies share the same fixed-length allocation and JS view. Empty component
// fields allocate nothing until a script first asks for their view.
template<class T>
class NumericArray
{
public:
	using Element = T;
	struct ScriptView
	{
		virtual ~ScriptView() = default;
		virtual std::span<T> values() const = 0;
	};

	NumericArray() = default;
	explicit NumericArray(size_t size)
	{
		if (!size) return;
		m_storage = std::make_shared<Storage>();
		m_storage->data = std::make_shared<T[]>(size);
		m_storage->size = size;
	}
	explicit NumericArray(std::vector<T>&& values)
	{
		if (values.empty()) return;
		auto owner = std::make_shared<std::vector<T>>(std::move(values));
		m_storage = std::make_shared<Storage>();
		m_storage->size = owner->size();
		m_storage->data = std::shared_ptr<T[]>(owner, owner->data());
	}
	explicit NumericArray(std::unique_ptr<ScriptView> view)
	{
		scriptView() = std::move(view);
	}

	std::span<T> values() const
	{
		if (!m_storage) return {};
		// JS can detach a buffer. Never cache an address borrowed from the VM.
		if (m_storage->script) return m_storage->script->values();
		return {m_storage->data.get(), m_storage->size};
	}

	size_t size() const { return values().size(); }
	T& operator[](size_t index) { return values()[index]; }
	const T& operator[](size_t index) const { return values()[index]; }

	// The external ArrayBuffer retains only the allocation, avoiding a cycle
	// through the script reference held by Storage.
	std::shared_ptr<T[]> allocation() const { return m_storage ? m_storage->data : nullptr; }
	std::unique_ptr<ScriptView>& scriptView() const
	{
		if (!m_storage) m_storage = std::make_shared<Storage>();
		return m_storage->script;
	}

private:
	struct Storage
	{
		std::shared_ptr<T[]> data;
		size_t size = 0;
		std::unique_ptr<ScriptView> script;
	};
	mutable std::shared_ptr<Storage> m_storage;
};

using Float32Array = NumericArray<float>;
using Int32Array = NumericArray<int32_t>;
using Uint8Array = NumericArray<uint8_t>;
using Uint32Array = NumericArray<uint32_t>;
