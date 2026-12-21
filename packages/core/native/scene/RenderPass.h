#pragma once
#include "Reflect.h"
#include <cstdint>

NB3DEnum()
enum class RenderPassKind : uint8_t
{
	Opaque = 0,
	Transparent = 1,
};
