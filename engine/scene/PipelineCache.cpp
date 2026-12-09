#include "PipelineCache.h"
#include "Embed.h"
#include "Log.h"
#include "Texture2D.h"
#include "PipelineCache.embed.h"

EMBED(kMeshSlang, "../shaders/mesh.slang")
EMBED(kWaterSlang, "../shaders/water.slang")

PipelineCache& PipelineCache::get()
{
	static PipelineCache s;
	return s;
}

static SharedPtr<Shader> compileStage(SDL_GPUDevice* device, const VibeEmbed& src, SDL_GPUShaderStage stage, const ShaderDefine* defines, int defineCount)
{
	const char* entry = stage == SDL_GPU_SHADERSTAGE_VERTEX ? "vertexMain" : "fragmentMain";
	return Shader::compile(device, stage, src, entry, defines, defineCount);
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
	const uint8_t white[] = {255, 255, 255, 255};
	m_defaultMaterial = makeShared<Material>();
	m_defaultMaterial->map = Texture2D::uploadRGBA(device, white, 1, 1);
	m_defaultMaterial->sampler = GpuSampler::linearRepeat(device);
	if (!m_defaultMaterial->map || !m_defaultMaterial->sampler)
	{
		shutdown();
		return false;
	}
	const ShaderDefine lit[] = { { "VERTEX_NORMALS", "1" }, { "VERTEX_UVS", "1" }, { "VERTEX_COLORS", "1" } };
	const auto formats = SDL_GetGPUShaderFormats(device);
	const char* hlsl = !(formats & SDL_GPU_SHADERFORMAT_SPIRV) &&
		(formats & (SDL_GPU_SHADERFORMAT_DXBC | SDL_GPU_SHADERFORMAT_DXIL)) ? "1" : "0";
	const ShaderDefine instanceVS[] = {
		{ "INSTANCED", "1" }, { "VERTEX_NORMALS", "1" }, { "VERTEX_UVS", "1" }, { "VERTEX_COLORS", "1" },
		{ "INSTANCE_HLSL", hlsl },
	};
	const ShaderDefine instanceFS[] = {
		{ "INSTANCED", "1" }, { "VERTEX_NORMALS", "1" }, { "VERTEX_UVS", "1" }, { "VERTEX_COLORS", "1" },
		{ "INSTANCE_FRAGMENT", "1" }, { "INSTANCE_HLSL", hlsl },
	};
	const ShaderDefine skin[] = { { "SKINNED", "1" }, { "VERTEX_NORMALS", "1" }, { "VERTEX_UVS", "1" } };
	m_lit.vs = compileStage(device, kMeshSlang, SDL_GPU_SHADERSTAGE_VERTEX, lit, 3);
	m_lit.fs = compileStage(device, kMeshSlang, SDL_GPU_SHADERSTAGE_FRAGMENT, lit, 3);
	m_instanced.vs = compileStage(device, kMeshSlang, SDL_GPU_SHADERSTAGE_VERTEX, instanceVS, 5);
	m_instanced.fs = compileStage(device, kMeshSlang, SDL_GPU_SHADERSTAGE_FRAGMENT, instanceFS, 6);
	m_skin.vs = compileStage(device, kMeshSlang, SDL_GPU_SHADERSTAGE_VERTEX, skin, 3);
	m_skin.fs = compileStage(device, kMeshSlang, SDL_GPU_SHADERSTAGE_FRAGMENT, skin, 3);
	m_water.vs = compileStage(device, kWaterSlang, SDL_GPU_SHADERSTAGE_VERTEX, nullptr, 0);
	m_water.fs = compileStage(device, kWaterSlang, SDL_GPU_SHADERSTAGE_FRAGMENT, nullptr, 0);
	m_ready = true;
	return ready(MaterialKind::Lit);
}

void PipelineCache::shutdown()
{
	m_cache.clear();
	m_defaultMaterial = nullptr;
	m_lit = {};
	m_skin = {};
	m_instanced = {};
	m_water = {};
	m_device = nullptr;
	m_ready = false;
}

const PipelineCache::Stage* PipelineCache::Slot(MaterialKind kind, bool skinned, bool instanced) const
{
	if (instanced)
		return kind == MaterialKind::Lit && !skinned ? &m_instanced : nullptr;
	if (kind == MaterialKind::Water)
		return &m_water;
	if (kind == MaterialKind::Debug)
		return nullptr;
	return skinned ? &m_skin : &m_lit;
}

bool PipelineCache::ready(MaterialKind kind, bool skinned, bool instanced) const
{
	const Stage* s = Slot(kind, skinned, instanced);
	return s && s->vs && s->fs;
}

Shader* PipelineCache::vertex(MaterialKind kind, bool skinned) const
{
	const Stage* s = Slot(kind, skinned);
	return s && s->vs ? s->vs.get() : nullptr;
}

Shader* PipelineCache::fragment(MaterialKind kind, bool skinned) const
{
	const Stage* s = Slot(kind, skinned);
	return s && s->fs ? s->fs.get() : nullptr;
}

static bool layoutSkinned(const MeshVertexBufferLayout& layout)
{
	return layout.has(VertexAttr::JointWeight) || layout.has(VertexAttr::JointIndex);
}

static uint32_t pipelineHash(const Material& m, const MeshVertexBufferLayout& layout, bool alpha, bool depthWrite)
{
	bool skinned = layoutSkinned(layout);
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
	const VertexBind* attrs, uint32_t nattr, bool blend, bool depthWrite, bool instanced)
{
	if (!m_ready || !layout.stride || !attrs || !nattr || nattr > 8)
		return nullptr;
	uint32_t hash = pipelineHash(material, layout, blend, depthWrite) | (instanced ? 1u << 15 : 0u);
	uint64_t key = ((uint64_t)layout.Hash() << 32) | hash;
	for (uint32_t i = 0; i < nattr; ++i)
		key = key * 0x100000001b3ull ^ (((uint64_t)attrs[i].attr << 8) | attrs[i].location);
	bool useSkin = (hash & (1u << 8)) != 0;
	bool cullNone = (hash & (1u << 9)) != 0;
	bool multiply = (hash & (1u << 10)) != 0;
	bool alpha = (hash & (1u << 11)) != 0;
	bool depth = (hash & (1u << 12)) != 0;
	bool test = (hash & (1u << 13)) == 0;
	bool line = (hash & (1u << 14)) != 0;
	MaterialKind kind = (MaterialKind)(hash & 0xffu);
	if (!ready(kind, useSkin, instanced))
		return nullptr;
		auto it = m_cache.find(key);
	if (it != m_cache.end())
		return it->second->handle();

	SDL_GPUColorTargetDescription color{};
	color.format = m_format;
	if (alpha || multiply)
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

	const Stage* stage = Slot(kind, useSkin, instanced);
	SDL_GPUVertexAttribute gpuAttrs[8]{};
	if (!stage || !layout.write(attrs, nattr, gpuAttrs))
		return nullptr;
		SDL_GPUVertexBufferDescription vbd{};
		vbd.slot = 0;
		vbd.input_rate = SDL_GPU_VERTEXINPUTRATE_VERTEX;
		vbd.pitch = layout.stride;

	SDL_GPUGraphicsPipelineCreateInfo pi{};
	pi.vertex_shader = stage->vs->handle();
	pi.fragment_shader = stage->fs->handle();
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
	pi.depth_stencil_state.enable_depth_test = test;
	pi.depth_stencil_state.enable_depth_write = test && depth;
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
		m_cache.emplace(key, pipe);
	return handle;
}
