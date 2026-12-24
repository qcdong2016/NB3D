#include "PipelineCache.h"
#include "StandardMaterial.h"
#include "Log.h"
#include "Texture2D.h"
#include <algorithm>

PipelineCache& PipelineCache::get()
{
	static PipelineCache s;
	return s;
}

bool PipelineCache::init(SDL_GPUDevice* device, SDL_GPUTextureFormat color)
{
	if (!device)
		return false;
	if (m_ready && m_device == device && m_format == color)
		return true;
	shutdown();
	m_device = device;
	m_format = color;
	m_ready = true;
	return true;
}

void PipelineCache::setDefaultMaterial(StandardMaterial* material)
{
	if (!material || !material->shader) return;
	const uint8_t white[] = {255, 255, 255, 255};
	material->map = Texture2D::uploadRGBA(m_device, white, 1, 1);
	material->sampler = GpuSampler::linearRepeat(m_device);
	if (material->map && material->sampler) m_defaultMaterial = material;
}

void PipelineCache::setPassShader(MaterialKind kind, PassShader* shader)
{
	m_cache.clear();
	m_passPipelines.clear();
	m_passes[kind] = shader;
}

const MeshShaderStages* PipelineCache::pass(MaterialKind kind) const
{
	auto it = m_passes.find(kind);
	return it != m_passes.end() && it->second ? &it->second->stages : nullptr;
}

SDL_GPUGraphicsPipeline* PipelineCache::fullscreen(MaterialKind kind, SDL_GPUTextureFormat target,
	SDL_GPUCompareOp depth, Composite composite)
{
	auto& cached = passPipeline(kind, target, uint32_t(depth) | (uint32_t(composite) << 8));
	if (cached) return cached->handle();
	const auto* stages = pass(kind);
	if (!ready() || !stages || !stages->vs || !stages->fs) return nullptr;
	SDL_GPUColorTargetDescription color{};
	color.format = target;
	if (composite == Composite::Multiply)
	{
		auto& blend = color.blend_state;
		blend.enable_blend = true;
		blend.color_blend_op = blend.alpha_blend_op = SDL_GPU_BLENDOP_ADD;
		blend.src_color_blendfactor = SDL_GPU_BLENDFACTOR_ZERO;
		blend.dst_color_blendfactor = SDL_GPU_BLENDFACTOR_SRC_COLOR;
		blend.src_alpha_blendfactor = SDL_GPU_BLENDFACTOR_ZERO;
		blend.dst_alpha_blendfactor = SDL_GPU_BLENDFACTOR_ONE;
	}
	SDL_GPUGraphicsPipelineCreateInfo info{};
	info.vertex_shader = stages->vs->handle();
	info.fragment_shader = stages->fs->handle();
	info.primitive_type = SDL_GPU_PRIMITIVETYPE_TRIANGLELIST;
	info.rasterizer_state.cull_mode = SDL_GPU_CULLMODE_NONE;
	info.multisample_state.sample_count = SDL_GPU_SAMPLECOUNT_1;
	info.depth_stencil_state.enable_depth_test = depth != SDL_GPU_COMPAREOP_INVALID;
	info.depth_stencil_state.compare_op = depth;
	info.target_info.num_color_targets = 1;
	info.target_info.color_target_descriptions = &color;
	info.target_info.has_depth_stencil_target = info.depth_stencil_state.enable_depth_test;
	if (info.target_info.has_depth_stencil_target)
		info.target_info.depth_stencil_format = SDL_GPU_TEXTUREFORMAT_D32_FLOAT;
	cached = GpuPipeline::create(m_device, info);
	if (!cached) LOG_ERROR("fullscreen pipeline {}: {}", int(kind), SDL_GetError());
	return cached ? cached->handle() : nullptr;
}

void PipelineCache::shutdown()
{
	m_cache.clear();
	m_passPipelines.clear();
	m_defaultMaterial = nullptr;
	m_passes.clear();
	m_device = nullptr;
	m_ready = false;
}

static uint32_t pipelineHash(const Material& m, bool skinned, bool alpha, bool depthWrite)
{
	uint32_t h = (uint32_t)m.kind;
	if (skinned)
		h |= 1u << 8;
	if (m.doubleSided || skinned || m.kind == MaterialKind::Water)
		h |= 1u << 9;
	if (m.kind == MaterialKind::Water)
		h |= 1u << 10;
	else if (alpha)
		h |= 1u << 11;
	if (m.kind == MaterialKind::Water || depthWrite)
		h |= 1u << 12;
	if (!m.depthTest)
		h |= 1u << 13;
	if (m.wireframe)
		h |= 1u << 14;
	return h;
}

SDL_GPUGraphicsPipeline* PipelineCache::get(const Material& material, const MeshVertexBufferLayout& layout,
	const VertexBind* attrs, uint32_t nattr, bool blend, bool depthWrite, bool instanced, bool crossFade, bool scalarTarget, bool twoSided)
{
	if (!ready() || !layout.stride || !attrs || !nattr || nattr > 8)
		return nullptr;
	// Static draws may use a mesh with skin data while binding only the static vertex attributes.
	const bool useSkin = std::any_of(attrs, attrs + nattr, [](const VertexBind& binding) {
		return binding.attr == VertexAttr::JointIndex;
	});
	uint32_t hash = pipelineHash(material, useSkin, blend, depthWrite) | (instanced ? 1u << 15 : 0u);
	if (scalarTarget)
	{
		hash |= 1u << 17;
		if (twoSided) hash |= 1u << 9;
	}
	if (crossFade) hash |= 1u << 16;
	uint64_t key = ((uint64_t)layout.Hash() << 32) | hash;
	for (uint32_t i = 0; i < nattr; ++i)
		key = key * 0x100000001b3ull ^ (((uint64_t)attrs[i].attr << 8) | attrs[i].location);
	bool cullNone = (hash & (1u << 9)) != 0;
	bool multiply = (hash & (1u << 10)) != 0;
	bool alpha = (hash & (1u << 11)) != 0;
	bool depth = (hash & (1u << 12)) != 0;
	bool test = (hash & (1u << 13)) == 0;
	bool line = (hash & (1u << 14)) != 0;
	MaterialKind kind = (MaterialKind)(hash & 0xffu);
	const auto* standard = dynamic_cast<const StandardMaterial*>(&material);
	auto* shader = standard ? standard->getShader() : nullptr;
	if (!shader && kind == MaterialKind::Lit) shader = m_defaultMaterial->getShader();
	const auto* stage = shader ? (useSkin ? &shader->skin : instanced ? &shader->instanced : &shader->lit)
		: pass(kind);
	if (!stage || !stage->vs || stage->vs->Device() != m_device) return nullptr;
	const auto& fragment = crossFade ? stage->fadeFs : stage->fs;
	if (!fragment) return nullptr;
	auto& cache = shader ? shader->pipelines : m_cache;
	const auto target = scalarTarget ? SDL_GPU_TEXTUREFORMAT_R32_FLOAT : m_format;
	key = key * 0x100000001b3ull ^ target;
	auto it = cache.find(key);
	if (it != cache.end())
		return it->second->handle();

	SDL_GPUColorTargetDescription color{};
	color.format = target;
	if (!scalarTarget && (alpha || multiply))
	{
		SDL_GPUColorTargetBlendState b{};
		b.enable_blend = true;
		b.enable_color_write_mask = true;
		b.color_write_mask = SDL_GPU_COLORCOMPONENT_R | SDL_GPU_COLORCOMPONENT_G | SDL_GPU_COLORCOMPONENT_B | SDL_GPU_COLORCOMPONENT_A;
		b.color_blend_op = SDL_GPU_BLENDOP_ADD;
		b.alpha_blend_op = SDL_GPU_BLENDOP_ADD;
		b.src_alpha_blendfactor = SDL_GPU_BLENDFACTOR_ONE;
		b.dst_alpha_blendfactor = multiply ? SDL_GPU_BLENDFACTOR_ONE : SDL_GPU_BLENDFACTOR_ONE_MINUS_SRC_ALPHA;
		if (multiply)
		{
			b.src_color_blendfactor = SDL_GPU_BLENDFACTOR_SRC_COLOR;
			b.dst_color_blendfactor = SDL_GPU_BLENDFACTOR_DST_COLOR;
		}
		else
		{
			b.src_color_blendfactor = SDL_GPU_BLENDFACTOR_SRC_ALPHA;
			b.dst_color_blendfactor = SDL_GPU_BLENDFACTOR_ONE_MINUS_SRC_ALPHA;
		}
		color.blend_state = b;
	}
	else
	{
		// Opaque and cutout fragments cover the pixel. Preserve the scene's opaque
		// clear alpha so the UI doesn't blend the texture's coverage a second time.
		color.blend_state.enable_color_write_mask = true;
		color.blend_state.color_write_mask = SDL_GPU_COLORCOMPONENT_R | SDL_GPU_COLORCOMPONENT_G | SDL_GPU_COLORCOMPONENT_B;
	}

	SDL_GPUVertexAttribute gpuAttrs[8]{};
	if (!layout.write(attrs, nattr, gpuAttrs))
		return nullptr;
	SDL_GPUVertexBufferDescription vbd{};
	vbd.slot = 0;
	vbd.input_rate = SDL_GPU_VERTEXINPUTRATE_VERTEX;
	vbd.pitch = layout.stride;

	SDL_GPUGraphicsPipelineCreateInfo pi{};
	pi.vertex_shader = stage->vs->handle();
	pi.fragment_shader = fragment->handle();
	pi.primitive_type = line ? SDL_GPU_PRIMITIVETYPE_LINELIST : SDL_GPU_PRIMITIVETYPE_TRIANGLELIST;
	pi.rasterizer_state.fill_mode = SDL_GPU_FILLMODE_FILL;
	pi.rasterizer_state.cull_mode = cullNone ? SDL_GPU_CULLMODE_NONE : SDL_GPU_CULLMODE_BACK;
	pi.rasterizer_state.front_face = SDL_GPU_FRONTFACE_CLOCKWISE;
	if (line && test)
	{
		pi.rasterizer_state.enable_depth_bias = true;
		pi.rasterizer_state.depth_bias_constant_factor = -2.f;
		pi.rasterizer_state.depth_bias_slope_factor = -1.f;
	}
	pi.multisample_state.sample_count = SDL_GPU_SAMPLECOUNT_1;
	pi.depth_stencil_state.enable_depth_test = scalarTarget || test;
	pi.depth_stencil_state.enable_depth_write = scalarTarget || (test && depth);
	pi.depth_stencil_state.compare_op = line ? SDL_GPU_COMPAREOP_LESS_OR_EQUAL : SDL_GPU_COMPAREOP_LESS;
	pi.target_info.num_color_targets = 1;
	pi.target_info.color_target_descriptions = &color;
	pi.target_info.has_depth_stencil_target = true;
	pi.target_info.depth_stencil_format = SDL_GPU_TEXTUREFORMAT_D32_FLOAT;
	pi.vertex_input_state.num_vertex_buffers = 1;
	pi.vertex_input_state.vertex_buffer_descriptions = &vbd;
	pi.vertex_input_state.num_vertex_attributes = nattr;
	pi.vertex_input_state.vertex_attributes = gpuAttrs;
	SharedPtr<GpuPipeline> pipe = GpuPipeline::create(m_device, pi);
	if (!pipe)
	{
		LOG_ERROR("mesh pipeline: {}", SDL_GetError());
		return nullptr;
	}
	SDL_GPUGraphicsPipeline* handle = pipe->handle();
	cache.emplace(key, pipe);
	return handle;
}
