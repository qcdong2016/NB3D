#pragma once
#include "Resource.h"
#include "math_types.hpp"
#include <cstdint>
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

private:
	std::vector<Matrix> m_keys;
	uint32_t m_ticks = 0;
	uint32_t m_stride = 0;
};
