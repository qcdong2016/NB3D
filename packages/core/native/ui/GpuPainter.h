#pragma once

#include "RenderBatcher.h"
#include <SDL3/SDL.h>
#include <vector>

namespace VibeUI {

struct PaintRect {
	SDL_GPUTexture* texture{};
	SDL_FRect rect{}, uv{};
	SDL_Color color{};
};

struct PaintVertex {
	float x, y, u, v;
	SDL_Color color;
};

class GpuPainter {
public:
	explicit GpuPainter(SDL_GPUDevice* device) : device_(device) {}
	~GpuPainter();

	bool init(SDL_GPUTextureFormat format, SDL_GPUShader* vertex, SDL_GPUShader* meshVertex, SDL_GPUShader* fragment);
	SDL_GPUTexture* texture(Uint32 width, Uint32 height);
	void release(SDL_GPUTexture* texture);
	void upload(SDL_GPUTexture* texture, const SDL_Rect& rect, const Uint8* rgba);
	SDL_GPUTexture* white() const { return white_; }
	bool hasDevice() const { return device_; }
	bool updateMesh(SDL_GPUBuffer*& buffer, Uint32& capacity, const void* data, Uint32 bytes);
	void releaseMesh(SDL_GPUBuffer* buffer);

	void begin(Uint32 width, Uint32 height, float scale);
	[[nodiscard]] RenderBatcher::CanvasScope canvasScope(bool enabled)
	{
		return RenderBatcher::CanvasScope(enabled ? &batcher_ : nullptr);
	}
	void clip(const SDL_FRect* rect);
	void fill(const SDL_FRect& rect, SDL_Color color);
	void draw(SDL_GPUTexture* texture, const SDL_FRect& uv, const SDL_FRect& rect, SDL_Color color);
	void drawMesh(SDL_GPUBuffer* buffer, Uint32 verts, float originX, float originY,
		const SDL_FRect& bounds, const SDL_FRect& clip);
	bool submit(SDL_GPUCommandBuffer* command, SDL_GPUTexture* target, bool clear);

private:
	struct Instance {
		float dst[4];
		float src[4];
		float color[4];
	};
	struct Upload { SDL_GPUTexture* texture; SDL_Rect rect; std::vector<Uint8> bytes; };
	struct MeshUpload { SDL_GPUBuffer* buffer; std::vector<Uint8> bytes; };
	bool reserve(Uint32 instanceBytes, Uint32 transferBytes);

	SDL_GPUDevice* device_{};
	SDL_GPUGraphicsPipeline* pipeline_{};
	SDL_GPUGraphicsPipeline* meshPipeline_{};
	SDL_GPUSampler* sampler_{};
	SDL_GPUTexture* white_{};
	SDL_GPUBuffer* quad_{};
	SDL_GPUBuffer* instances_{};
	SDL_GPUTransferBuffer* transfer_{};
	Uint32 instanceCapacity_{}, transferCapacity_{};
	Uint32 width_{}, height_{};
	float scale_{1};
	SDL_Rect clip_{};
	bool quadUploaded_{};
	RenderBatcher batcher_;
	std::vector<Upload> uploads_;
	std::vector<MeshUpload> meshUploads_;
};

}
