#include "ParticleSystem.h"
#include "PipelineCache.h"
#include "Log.h"

SDL_GPUGraphicsPipeline* ParticleSystem::particlePipeline(PipelineCache& cache, bool additive)
{
	auto& cached = cache.passPipeline(MaterialKind::Particle, cache.format(), additive);
	if (cached) return cached->handle();
	const auto* stages = cache.pass(MaterialKind::Particle);
	if (!cache.ready() || !stages || !stages->vs || !stages->fs) return nullptr;
	SDL_GPUVertexAttribute attrs[5]{};
	for (uint32_t i = 0; i < 5; ++i) attrs[i] = {i, 0, SDL_GPU_VERTEXELEMENTFORMAT_FLOAT4, i*16};
	SDL_GPUVertexBufferDescription buffer{};
	buffer.pitch = 80;
	buffer.input_rate = SDL_GPU_VERTEXINPUTRATE_INSTANCE;
	SDL_GPUColorTargetDescription color{};
	color.format = cache.format();
	auto& blend = color.blend_state;
	blend.enable_blend = true;
	blend.color_blend_op = blend.alpha_blend_op = SDL_GPU_BLENDOP_ADD;
	blend.src_color_blendfactor = SDL_GPU_BLENDFACTOR_SRC_ALPHA;
	blend.dst_color_blendfactor = additive ? SDL_GPU_BLENDFACTOR_ONE : SDL_GPU_BLENDFACTOR_ONE_MINUS_SRC_ALPHA;
	blend.src_alpha_blendfactor = SDL_GPU_BLENDFACTOR_ONE;
	blend.dst_alpha_blendfactor = SDL_GPU_BLENDFACTOR_ONE_MINUS_SRC_ALPHA;
	SDL_GPUGraphicsPipelineCreateInfo info{};
	info.vertex_shader = stages->vs->handle();
	info.fragment_shader = stages->fs->handle();
	info.primitive_type = SDL_GPU_PRIMITIVETYPE_TRIANGLELIST;
	info.rasterizer_state.fill_mode = SDL_GPU_FILLMODE_FILL;
	info.rasterizer_state.cull_mode = SDL_GPU_CULLMODE_NONE;
	info.multisample_state.sample_count = SDL_GPU_SAMPLECOUNT_1;
	info.depth_stencil_state.enable_depth_test = true;
	info.depth_stencil_state.compare_op = SDL_GPU_COMPAREOP_LESS_OR_EQUAL;
	info.target_info.num_color_targets = 1;
	info.target_info.color_target_descriptions = &color;
	info.target_info.has_depth_stencil_target = true;
	info.target_info.depth_stencil_format = SDL_GPU_TEXTUREFORMAT_D32_FLOAT;
	info.vertex_input_state.num_vertex_buffers = 1;
	info.vertex_input_state.vertex_buffer_descriptions = &buffer;
	info.vertex_input_state.num_vertex_attributes = 5;
	info.vertex_input_state.vertex_attributes = attrs;
	cached = GpuPipeline::create(cache.device(), info);
	if (!cached) LOG_ERROR("particle pipeline: {}", SDL_GetError());
	return cached ? cached->handle() : nullptr;
}
