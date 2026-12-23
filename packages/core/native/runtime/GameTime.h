#pragma once

#include <algorithm>
#include <cstdint>

// Each game excludes its own loading and pause intervals.
struct GameTime
{
	static constexpr double fixedDelta = 1.0 / 60.0;
	static constexpr unsigned maxSteps = 5;
	uint64_t lastTick{};
	double accumulator{};
	double scale{1};

	double elapsed(uint64_t now)
	{
		const double seconds = lastTick && now > lastTick ? (now - lastTick) * 1e-9 : 0;
		lastTick = now;
		return std::min(seconds, 0.25);
	}

	double advance(double seconds)
	{
		const double dt = seconds * scale;
		accumulator = std::min(accumulator + dt, fixedDelta * maxSteps);
		return dt;
	}

	bool takeFixedStep()
	{
		if (accumulator < fixedDelta) return false;
		accumulator -= fixedDelta;
		return true;
	}
};
