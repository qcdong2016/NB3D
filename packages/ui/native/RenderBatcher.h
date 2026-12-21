#pragma once

#include <SDL3/SDL.h>
#include <limits>
#include <span>
#include <vector>

namespace NB3DUI {

class RenderBatcher {
public:
	static constexpr size_t End = std::numeric_limits<size_t>::max();

	class CanvasScope {
	public:
		explicit CanvasScope(RenderBatcher* batcher) : batcher_(batcher)
		{
			if (!batcher_) return;
			firstBatch_ = batcher_->batches_.size();
			previousFloor_ = batcher_->batchFloor_;
			batcher_->batchFloor_ = firstBatch_;
		}
		~CanvasScope()
		{
			if (!batcher_) return;
			const size_t end = batcher_->batches_.size();
			// A canvas that emitted nothing leaves the surrounding batches mergeable.
			batcher_->batchFloor_ = end == firstBatch_ ? previousFloor_ : end;
		}
		CanvasScope(const CanvasScope&) = delete;
		CanvasScope& operator=(const CanvasScope&) = delete;

	private:
		RenderBatcher* batcher_;
		size_t firstBatch_{};
		size_t previousFloor_{};
	};

	struct Quad {
		SDL_FRect pixels, uv;
		SDL_Color color;
		size_t next{End};
	};

		struct Batch {
			SDL_GPUTexture* texture;
			SDL_Rect coverage;
			size_t first, last;
			Uint32 count{1};
			SDL_GPUBuffer* mesh{};
			Uint32 meshVerts{};
			float originX{}, originY{};
			SDL_Rect scissor{};
			bool useScissor{};
		};

		void clear();
		void add(SDL_GPUTexture* texture, const SDL_FRect& pixels, const SDL_FRect& uv,
			SDL_Color color, const SDL_Rect& clip);
		void addMesh(SDL_GPUBuffer* mesh, Uint32 verts, float originX, float originY,
			const SDL_Rect& coverage, const SDL_Rect& scissor, bool useScissor);

	std::span<const Batch> batches() const { return batches_; }
	std::span<const Quad> quads() const { return quads_; }

private:
	std::vector<Batch> batches_;
	std::vector<Quad> quads_;
	size_t batchFloor_{};
};

}
