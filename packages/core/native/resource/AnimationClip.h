#pragma once
#include "Resource.h"
#include "math_types.hpp"
#include <array>
#include <cstdint>
#include <unordered_map>
#include <string_view>
#include <string>
#include <vector>
#include "AnimationClip.generated.h"

VibeClass()
class AnimationClip : public Resource
{
	GENERATED_BODY()
public:
	explicit AnimationClip(std::string path) : Resource(std::move(path)) {}
	AnimationClip() : Resource({}) {}
	bool load(const std::string&) override { return false; }
	void setKeys(std::vector<Matrix> keys, uint32_t ticks, uint32_t stride);
	uint32_t ticks() const { return m_ticks; }
	const Matrix* sample(uint32_t tick, uint32_t boneId) const;

	bool loadTracks(std::string_view json);
	bool hasTracks() const { return !m_tracks.empty(); }
	double duration() const { return m_duration; }
	bool sampleTrack(uint32_t target, double seconds, Matrix& result) const;

private:
	using Value = std::array<float, 4>;
	enum class Interpolation { Linear, Step, CubicSpline };
	struct Channel
	{
		Interpolation mode = Interpolation::Linear;
		std::vector<float> times;
		std::vector<Value> values;
		Value sample(double seconds, bool rotation) const;
	};
	struct Track
	{
		std::array<Value, 3> rest;
		std::array<Channel, 3> channels;
	};

	std::unordered_map<uint32_t, Track> m_tracks;
	double m_duration = 0;
	std::vector<Matrix> m_keys;
	uint32_t m_ticks = 0;
	uint32_t m_stride = 0;
};
