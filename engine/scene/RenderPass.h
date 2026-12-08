#pragma once
#include "Reflect.h"
#include <cstdint>

VibeEnum()
enum class RenderPassKind : uint8_t
{
	Opaque = 0,
	Transparent = 1,
};
