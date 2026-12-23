#pragma once

#include "System.h"
#include <algorithm>
#include <initializer_list>
#include <memory>
#include <vector>

struct SystemRegistry
{
	struct Entry
	{
		std::unique_ptr<System> (*create)();
		std::vector<UpdatePhase> phases;
		int order;
	};
	std::vector<Entry> entries;
	std::vector<size_t> updateOrder;

	template<class T>
	void add(std::initializer_list<UpdatePhase> phases, int order)
	{
		const auto position = std::upper_bound(updateOrder.begin(), updateOrder.end(), order,
			[&](int value, size_t index) { return value < entries[index].order; });
		updateOrder.insert(position, entries.size());
		entries.push_back({[]() -> std::unique_ptr<System> { return std::make_unique<T>(); }, phases, order});
	}
};
