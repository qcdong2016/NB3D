#include "GpuPainter.h"
#include "../core/RenderStats.h"
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstring>

namespace VibeUI {
namespace {
Uint32 alignUp(Uint32 n, Uint32 alignment)
{
	return (n + alignment - 1) & ~(alignment - 1);
}

SDL_Rect pixels(const SDL_FRect& rect, float scale)
{
	const int left = int(std::floor(rect.x * scale)), top = int(std::floor(rect.y * scale));
	return {left, top, int(std::ceil((rect.x + rect.w) * scale)) - left,
		int(std::ceil((rect.y + rect.h) * scale)) - top};
}

struct Frame {
	float viewportX, viewportY, originX, originY, scale, pad0, pad1, pad2;
};
}

GpuPainter::~GpuPainter()
{
	if (white_) SDL_ReleaseGPUTexture(device_, white_);
	if (quad_) SDL_ReleaseGPUBuffer(device_, quad_);
	if (instances_) SDL_ReleaseGPUBuffer(device_, instances_);
	if (transfer_) SDL_ReleaseGPUTransferBuffer(device_, transfer_);
	if (sampler_) SDL_ReleaseGPUSampler(device_, sampler_);
	if (meshPipeline_) SDL_ReleaseGPUGraphicsPipeline(device_, meshPipeline_);
	if (pipeline_) SDL_ReleaseGPUGraphicsPipeline(device_, pipeline_);
}

bool GpuPainter::init(SDL_GPUTextureFormat format, SDL_GPUShader* vertex, SDL_GPUShader* meshVertex, SDL_GPUShader* fragment)
{
	if (!device_ || !vertex || !meshVertex || !fragment || pipeline_) return false;
	SDL_GPUColorTargetDescription target{};
	target.format = format;
	target.blend_state.enable_blend = true;
	target.blend_state.src_color_blendfactor = SDL_GPU_BLENDFACTOR_SRC_ALPHA;
	target.blend_state.dst_color_blendfactor = SDL_GPU_BLENDFACTOR_ONE_MINUS_SRC_ALPHA;
	target.blend_state.color_blend_op = SDL_GPU_BLENDOP_ADD;
	target.blend_state.src_alpha_blendfactor = SDL_GPU_BLENDFACTOR_ONE;
	target.blend_state.dst_alpha_blendfactor = SDL_GPU_BLENDFACTOR_ONE_MINUS_SRC_ALPHA;
	target.blend_state.alpha_blend_op = SDL_GPU_BLENDOP_ADD;

	const SDL_GPUVertexBufferDescription instanceBuffers[] = {
		{0, sizeof(float) * 2, SDL_GPU_VERTEXINPUTRATE_VERTEX, 0},
		{1, sizeof(Instance), SDL_GPU_VERTEXINPUTRATE_INSTANCE, 0},
	};
	const SDL_GPUVertexAttribute instanceAttributes[] = {
		{0, 0, SDL_GPU_VERTEXELEMENTFORMAT_FLOAT2, 0},
		{1, 1, SDL_GPU_VERTEXELEMENTFORMAT_FLOAT4, offsetof(Instance, dst)},
		{2, 1, SDL_GPU_VERTEXELEMENTFORMAT_FLOAT4, offsetof(Instance, src)},
		{3, 1, SDL_GPU_VERTEXELEMENTFORMAT_FLOAT4, offsetof(Instance, color)},
	};
	SDL_GPUGraphicsPipelineCreateInfo info{};
	info.vertex_shader = vertex;
	info.fragment_shader = fragment;
	info.primitive_type = SDL_GPU_PRIMITIVETYPE_TRIANGLELIST;
	info.vertex_input_state = {instanceBuffers, 2, instanceAttributes, 4};
	info.target_info.color_target_descriptions = &target;
	info.target_info.num_color_targets = 1;
	pipeline_ = SDL_CreateGPUGraphicsPipeline(device_, &info);

	const SDL_GPUVertexBufferDescription meshBuffer{0, sizeof(PaintVertex), SDL_GPU_VERTEXINPUTRATE_VERTEX, 0};
	const SDL_GPUVertexAttribute meshAttributes[] = {
		{0, 0, SDL_GPU_VERTEXELEMENTFORMAT_FLOAT2, offsetof(PaintVertex, x)},
		{1, 0, SDL_GPU_VERTEXELEMENTFORMAT_FLOAT2, offsetof(PaintVertex, u)},
		{2, 0, SDL_GPU_VERTEXELEMENTFORMAT_UBYTE4_NORM, offsetof(PaintVertex, color)},
	};
	info.vertex_shader = meshVertex;
	info.vertex_input_state = {&meshBuffer, 1, meshAttributes, 3};
	meshPipeline_ = SDL_CreateGPUGraphicsPipeline(device_, &info);

	SDL_GPUSamplerCreateInfo sampling{};
	sampling.min_filter = sampling.mag_filter = SDL_GPU_FILTER_NEAREST;
	sampling.address_mode_u = sampling.address_mode_v = sampling.address_mode_w = SDL_GPU_SAMPLERADDRESSMODE_CLAMP_TO_EDGE;
	sampler_ = SDL_CreateGPUSampler(device_, &sampling);
	white_ = texture(1, 1);
	const Uint8 white[] = {255, 255, 255, 255};
	if (white_) upload(white_, {0, 0, 1, 1}, white);
	SDL_GPUBufferCreateInfo quad{};
	quad.usage = SDL_GPU_BUFFERUSAGE_VERTEX;
	quad.size = sizeof(float) * 12;
	quad_ = SDL_CreateGPUBuffer(device_, &quad);
	return pipeline_ && meshPipeline_ && sampler_ && white_ && quad_;
}

SDL_GPUTexture* GpuPainter::texture(Uint32 width, Uint32 height)
{
	if (!device_) return nullptr;
	SDL_GPUTextureCreateInfo info{};
	info.type = SDL_GPU_TEXTURETYPE_2D;
	info.format = SDL_GPU_TEXTUREFORMAT_R8G8B8A8_UNORM;
	info.usage = SDL_GPU_TEXTUREUSAGE_SAMPLER;
	info.width = width;
	info.height = height;
	info.layer_count_or_depth = info.num_levels = 1;
	return SDL_CreateGPUTexture(device_, &info);
}

void GpuPainter::release(SDL_GPUTexture* texture)
{
	if (!texture) return;
	std::erase_if(uploads_, [texture](const Upload& pending) { return pending.texture == texture; });
	SDL_ReleaseGPUTexture(device_, texture);
}

void GpuPainter::upload(SDL_GPUTexture* texture, const SDL_Rect& rect, const Uint8* rgba)
{
	uploads_.push_back({texture, rect, {rgba, rgba + size_t(rect.w) * rect.h * 4}});
}

bool GpuPainter::updateMesh(SDL_GPUBuffer*& buffer, Uint32& capacity, const void* data, Uint32 bytes)
{
	if (!device_ || !data || !bytes) return false;
	if (!buffer || capacity < bytes)
	{
		SDL_GPUBufferCreateInfo info{};
		info.usage = SDL_GPU_BUFFERUSAGE_VERTEX;
		info.size = std::max(bytes, std::max(capacity * 2, 256u));
		auto* replacement = SDL_CreateGPUBuffer(device_, &info);
		if (!replacement) return false;
		if (buffer) releaseMesh(buffer);
		buffer = replacement;
		capacity = info.size;
	}
	const auto* bytesBegin = static_cast<const Uint8*>(data);
	std::erase_if(meshUploads_, [buffer](const MeshUpload& pending) { return pending.buffer == buffer; });
	meshUploads_.push_back({buffer, {bytesBegin, bytesBegin + bytes}});
	return true;
}

void GpuPainter::releaseMesh(SDL_GPUBuffer* buffer)
{
	if (!buffer) return;
	std::erase_if(meshUploads_, [buffer](const MeshUpload& pending) { return pending.buffer == buffer; });
	SDL_ReleaseGPUBuffer(device_, buffer);
}

void GpuPainter::begin(Uint32 width, Uint32 height, float scale)
{
	width_ = width;
	height_ = height;
	scale_ = scale;
	batcher_.clear();
	clip(nullptr);
}

void GpuPainter::clip(const SDL_FRect* rect)
{
	const SDL_Rect viewport{0, 0, int(width_), int(height_)};
	if (!rect)
	{
		clip_ = viewport;
		return;
	}
	const auto area = pixels(*rect, scale_);
	if (!SDL_GetRectIntersection(&viewport, &area, &clip_)) clip_ = {};
}

void GpuPainter::fill(const SDL_FRect& rect, SDL_Color color)
{
	draw(white_, {0, 0, 1, 1}, rect, color);
}

void GpuPainter::draw(SDL_GPUTexture* texture, const SDL_FRect& uv, const SDL_FRect& rect, SDL_Color color)
{
	batcher_.add(texture, {rect.x * scale_, rect.y * scale_, rect.w * scale_, rect.h * scale_}, uv, color, clip_);
}

void GpuPainter::drawMesh(SDL_GPUBuffer* buffer, Uint32 verts, float originX, float originY,
	const SDL_FRect& bounds, const SDL_FRect& clip)
{
	if (!buffer || !verts) return;
	SDL_FRect visible;
	if (!SDL_GetRectIntersectionFloat(&bounds, &clip, &visible) || visible.w <= 0.f || visible.h <= 0.f) return;
	const SDL_Rect viewport{0, 0, int(width_), int(height_)};
	SDL_Rect scissor{};
	const auto area = pixels(clip, scale_);
	if (!SDL_GetRectIntersection(&viewport, &area, &scissor)) return;
	const auto coverage = pixels(visible, scale_);
	const auto ink = pixels(bounds, scale_);
	const bool partial = ink.x < scissor.x || ink.y < scissor.y ||
		ink.x + ink.w > scissor.x + scissor.w || ink.y + ink.h > scissor.y + scissor.h;
	batcher_.addMesh(buffer, verts, originX, originY, coverage, scissor, partial);
}

bool GpuPainter::reserve(Uint32 instanceBytes, Uint32 transferBytes)
{
	if (instanceBytes > instanceCapacity_)
	{
		SDL_GPUBufferCreateInfo info{};
		info.usage = SDL_GPU_BUFFERUSAGE_VERTEX;
		info.size = std::max(instanceBytes, std::max(instanceCapacity_ * 2, 4096u));
		auto* buffer = SDL_CreateGPUBuffer(device_, &info);
		if (!buffer) return false;
		if (instances_) SDL_ReleaseGPUBuffer(device_, instances_);
		instances_ = buffer;
		instanceCapacity_ = info.size;
	}
	if (transferBytes > transferCapacity_)
	{
		SDL_GPUTransferBufferCreateInfo info{};
		info.usage = SDL_GPU_TRANSFERBUFFERUSAGE_UPLOAD;
		info.size = std::max(transferBytes, std::max(transferCapacity_ * 2, 4096u));
		auto* buffer = SDL_CreateGPUTransferBuffer(device_, &info);
		if (!buffer) return false;
		if (transfer_) SDL_ReleaseGPUTransferBuffer(device_, transfer_);
		transfer_ = buffer;
		transferCapacity_ = info.size;
	}
	return true;
}

bool GpuPainter::submit(SDL_GPUCommandBuffer* command, SDL_GPUTexture* target, bool clear)
{
	if (!pipeline_ || !meshPipeline_ || !sampler_ || !white_ || !quad_ || !command || !target) return false;
	const auto batches = batcher_.batches();
	const auto quads = batcher_.quads();
	std::vector<Instance> instances;
	for (const auto& batch : batches)
	{
		if (batch.mesh) continue;
		for (size_t index = batch.first; index != RenderBatcher::End; index = quads[index].next)
		{
			const auto& quad = quads[index];
			Instance instance{};
			instance.dst[0] = quad.pixels.x;
			instance.dst[1] = quad.pixels.y;
			instance.dst[2] = quad.pixels.w;
			instance.dst[3] = quad.pixels.h;
			instance.src[0] = quad.uv.x;
			instance.src[1] = quad.uv.y;
			instance.src[2] = quad.uv.w;
			instance.src[3] = quad.uv.h;
			instance.color[0] = quad.color.r / 255.f;
			instance.color[1] = quad.color.g / 255.f;
			instance.color[2] = quad.color.b / 255.f;
			instance.color[3] = quad.color.a / 255.f;
			instances.push_back(instance);
		}
	}
	const Uint32 instanceBytes = Uint32(instances.size() * sizeof(Instance));
	const Uint32 quadBytes = quadUploaded_ ? 0 : sizeof(float) * 12;
	Uint32 total = instanceBytes;
	std::vector<Uint32> textureOffsets;
	std::vector<Uint32> meshOffsets;
	textureOffsets.reserve(uploads_.size());
	meshOffsets.reserve(meshUploads_.size());
	auto claim = [&](Uint32 bytes, Uint32 alignment, std::vector<Uint32>& offsets) {
		const Uint32 offset = alignUp(total, alignment);
		offsets.push_back(offset);
		total = offset + bytes;
	};
	if (quadBytes) claim(quadBytes, 4, meshOffsets);
	for (const auto& mesh : meshUploads_) claim(Uint32(mesh.bytes.size()), 256, meshOffsets);
	const Uint32 meshBegin = quadBytes ? 1u : 0u;
	for (const auto& upload : uploads_) claim(Uint32(upload.bytes.size()), 512, textureOffsets);
	if (total)
	{
		if (!reserve(instanceBytes, total)) return false;
		auto* bytes = static_cast<Uint8*>(SDL_MapGPUTransferBuffer(device_, transfer_, true));
		if (!bytes) return false;
		if (instanceBytes) std::memcpy(bytes, instances.data(), instanceBytes);
		if (quadBytes)
		{
			const float corners[] = {0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1};
			std::memcpy(bytes + meshOffsets[0], corners, sizeof(corners));
		}
		for (size_t i = 0; i < meshUploads_.size(); ++i)
			std::memcpy(bytes + meshOffsets[meshBegin + i], meshUploads_[i].bytes.data(), meshUploads_[i].bytes.size());
		for (size_t i = 0; i < uploads_.size(); ++i)
			std::memcpy(bytes + textureOffsets[i], uploads_[i].bytes.data(), uploads_[i].bytes.size());
		SDL_UnmapGPUTransferBuffer(device_, transfer_);
		auto* copy = SDL_BeginGPUCopyPass(command);
		if (!copy) return false;
		if (instanceBytes)
		{
			const SDL_GPUTransferBufferLocation source{transfer_, 0};
			const SDL_GPUBufferRegion dest{instances_, 0, instanceBytes};
			SDL_UploadToGPUBuffer(copy, &source, &dest, true);
		}
		if (quadBytes)
		{
			const SDL_GPUTransferBufferLocation source{transfer_, meshOffsets[0]};
			const SDL_GPUBufferRegion dest{quad_, 0, quadBytes};
			SDL_UploadToGPUBuffer(copy, &source, &dest, true);
		}
		for (size_t i = 0; i < meshUploads_.size(); ++i)
		{
			const Uint32 size = Uint32(meshUploads_[i].bytes.size());
			const SDL_GPUTransferBufferLocation source{transfer_, meshOffsets[meshBegin + i]};
			const SDL_GPUBufferRegion dest{meshUploads_[i].buffer, 0, size};
			SDL_UploadToGPUBuffer(copy, &source, &dest, true);
		}
		for (size_t i = 0; i < uploads_.size(); ++i)
		{
			const auto& upload = uploads_[i];
			const SDL_GPUTextureTransferInfo source{transfer_, textureOffsets[i], 0, 0};
			const SDL_GPUTextureRegion dest{upload.texture, 0, 0, Uint32(upload.rect.x), Uint32(upload.rect.y),
				0, Uint32(upload.rect.w), Uint32(upload.rect.h), 1};
			SDL_UploadToGPUTexture(copy, &source, &dest, false);
		}
		SDL_EndGPUCopyPass(copy);
		uploads_.clear();
		meshUploads_.clear();
		if (quadBytes) quadUploaded_ = true;
	}
	const bool drawing = !batches.empty();
	if (!drawing && !clear) return true;
	SDL_GPUColorTargetInfo color{};
	color.texture = target;
	color.load_op = clear ? SDL_GPU_LOADOP_CLEAR : SDL_GPU_LOADOP_LOAD;
	color.store_op = SDL_GPU_STOREOP_STORE;
	color.clear_color = {0.055f, 0.055f, 0.058f, 1.f};
	auto* pass = SDL_BeginGPURenderPass(command, &color, 1, nullptr);
	if (!pass) return false;
	if (drawing)
	{
		const SDL_Rect viewport{0, 0, int(width_), int(height_)};
		bool scissored = false;
		SDL_GPUGraphicsPipeline* bound = nullptr;
		SDL_GPUTexture* texture = nullptr;
		Uint32 first = 0;
		auto bindPipeline = [&](SDL_GPUGraphicsPipeline* pipeline) {
			if (bound == pipeline) return;
			SDL_BindGPUGraphicsPipeline(pass, pipeline);
			bound = pipeline;
		};
		for (const auto& batch : batches)
		{
			if (batch.useScissor != scissored || (batch.useScissor && scissored))
			{
				const SDL_Rect& rect = batch.useScissor ? batch.scissor : viewport;
				SDL_SetGPUScissor(pass, &rect);
				scissored = batch.useScissor;
			}
			if (batch.mesh)
			{
				bindPipeline(meshPipeline_);
				if (texture != white_)
				{
					const SDL_GPUTextureSamplerBinding sampled{white_, sampler_};
					SDL_BindGPUFragmentSamplers(pass, 0, &sampled, 1);
					texture = white_;
				}
				const SDL_GPUBufferBinding vertex{batch.mesh, 0};
				SDL_BindGPUVertexBuffers(pass, 0, &vertex, 1);
				const Frame frame{float(width_), float(height_), batch.originX, batch.originY, scale_, 0, 0, 0};
				SDL_PushGPUVertexUniformData(command, 0, &frame, sizeof(frame));
				SDL_DrawGPUPrimitives(pass, batch.meshVerts, 1, 0, 0);
				RenderStats::draw(RenderStats::Pass::VibeUI, batch.meshVerts);
				continue;
			}
			bindPipeline(pipeline_);
			const SDL_GPUBufferBinding buffers[] = {{quad_, 0}, {instances_, 0}};
			SDL_BindGPUVertexBuffers(pass, 0, buffers, 2);
			if (batch.texture != texture)
			{
				const SDL_GPUTextureSamplerBinding sampled{batch.texture, sampler_};
				SDL_BindGPUFragmentSamplers(pass, 0, &sampled, 1);
				texture = batch.texture;
			}
			const Frame frame{float(width_), float(height_), 0, 0, 1, 0, 0, 0};
			SDL_PushGPUVertexUniformData(command, 0, &frame, sizeof(frame));
			SDL_DrawGPUPrimitives(pass, 6, batch.count, 0, first);
			RenderStats::draw(RenderStats::Pass::VibeUI, 6, batch.count);
			first += batch.count;
		}
	}
	SDL_EndGPURenderPass(pass);
	return true;
}

}
