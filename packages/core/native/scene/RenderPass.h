#pragma once
#include "Reflect.h"
#include <cstdint>

NB3DEnum()
enum class RenderPassKind : uint8_t
{
	Opaque = 0,
	Transparent = 1,
};

enum class MeshPass : uint32_t { Forward, Shadow, Picking, DepthNormal, Motion };
