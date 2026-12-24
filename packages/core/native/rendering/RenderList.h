#pragma once
#include "math_types.hpp"
#include <SDL3/SDL_gpu.h>
#include "RenderPass.h"
#include <span>
#include <vector>

class Drawable;
class Material;
class Mesh;
struct RenderView;

struct RenderItem
{
	Drawable* drawable;
	Mesh* mesh;
	const Material* material;
	int slot;
	float depth;
	bool secondary;
	bool cutout;
};

struct RenderList
{
	std::vector<RenderItem> opaque, transparent;
	void build(std::span<Drawable* const> visible, const Matrix& view, bool shadow = false);
	void drawTransparent(RenderView& view, SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& vp) const;
};
