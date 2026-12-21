#include "RenderBatcher.h"
#include <cmath>

namespace NB3DUI {
namespace {

constexpr size_t MaxLookback = 16;

SDL_Rect pixelCoverage(const SDL_FRect& rect)
{
	const int x = int(std::floor(rect.x)), y = int(std::floor(rect.y));
	return {x, y, int(std::ceil(rect.x + rect.w)) - x, int(std::ceil(rect.y + rect.h)) - y};
}

}

void RenderBatcher::clear()
{
	batches_.clear();
	quads_.clear();
	batchFloor_ = 0;
}

void RenderBatcher::add(SDL_GPUTexture* texture, const SDL_FRect& pixels, const SDL_FRect& uv,
	SDL_Color color, const SDL_Rect& clip)
{
	if (!texture || !color.a || pixels.w <= 0 || pixels.h <= 0 || clip.w <= 0 || clip.h <= 0) return;
	const SDL_FRect scissor{float(clip.x), float(clip.y), float(clip.w), float(clip.h)};
	SDL_FRect visible;
	if (!SDL_GetRectIntersectionFloat(&pixels, &scissor, &visible) || visible.w <= 0.f || visible.h <= 0.f) return;
	const SDL_FRect cropped{
		uv.x + uv.w * ((visible.x - pixels.x) / pixels.w),
		uv.y + uv.h * ((visible.y - pixels.y) / pixels.h),
		uv.w * (visible.w / pixels.w),
		uv.h * (visible.h / pixels.h)
	};
	const size_t index = quads_.size();
	quads_.push_back({visible, cropped, color});
	const auto coverage = pixelCoverage(visible);

	// Crossing a batch is safe only when it cannot touch the new quad's pixels.
	for (size_t i = batches_.size(), remaining = MaxLookback; i > batchFloor_ && remaining; --remaining)
	{
		auto& batch = batches_[--i];
		if (batch.mesh)
		{
			if (SDL_HasRectIntersection(&batch.coverage, &coverage)) break;
			continue;
		}
		if (batch.texture == texture)
		{
			quads_[batch.last].next = index;
			batch.last = index;
			++batch.count;
			SDL_Rect united;
			SDL_GetRectUnion(&batch.coverage, &coverage, &united);
			batch.coverage = united;
			return;
		}
		if (SDL_HasRectIntersection(&batch.coverage, &coverage)) break;
	}
	batches_.push_back({texture, coverage, index, index});
}

void RenderBatcher::addMesh(SDL_GPUBuffer* mesh, Uint32 verts, float originX, float originY,
	const SDL_Rect& coverage, const SDL_Rect& scissor, bool useScissor)
{
	if (!mesh || !verts || coverage.w <= 0 || coverage.h <= 0) return;
	Batch batch{};
	batch.coverage = coverage;
	batch.first = batch.last = End;
	batch.mesh = mesh;
	batch.meshVerts = verts;
	batch.originX = originX;
	batch.originY = originY;
	batch.scissor = scissor;
	batch.useScissor = useScissor;
	batches_.push_back(batch);
}

}
