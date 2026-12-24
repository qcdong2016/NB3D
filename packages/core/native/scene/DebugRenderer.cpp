#include "Renderer.h"
#include "RenderStats.h"
#include "DebugRenderer.h"
#include "Log.h"
#include "Scene.h"
#include "Node.h"
#include "PipelineCache.h"
#include <cstring>

DebugRenderer::~DebugRenderer()
{
	shutdown();
}

void DebugRenderer::onSceneSet(Scene* scene)
{
	Drawable::onSceneSet(scene);
	if (!scene)
		return;
	if (!m_ready)
	{
		PipelineCache& cache = PipelineCache::get();
		if (!cache.device() || !init(cache.device(), cache.format()))
			return;
	}
	setPassMask(3);
	setOrder(3000);
	setDrawable(true);
}

SharedPtr<Node> debugMount(Scene* scene, SDL_GPUDevice* device, SDL_GPUTextureFormat fmt)
{
	if (!scene || !scene->root())
		return nullptr;
	auto node = makeShared<Node>();
	auto draw = node->createComponent<DebugRenderer>();
	if (!draw->init(device, fmt))
		return nullptr;
	scene->root()->addChild(node.get());
	return node;
}

static SharedPtr<GpuPipeline> makePipe(SDL_GPUDevice* device, SDL_GPUTextureFormat format, SDL_GPUShader* vs, SDL_GPUShader* fs, bool lines, bool depth, bool writeDepth = true)
{
	SDL_GPUVertexAttribute attrs[2] = {
		{ 0, 0, SDL_GPU_VERTEXELEMENTFORMAT_FLOAT3, 0 },
		{ 1, 0, SDL_GPU_VERTEXELEMENTFORMAT_FLOAT4, 12 },
	};
	SDL_GPUVertexBufferDescription vbd{};
	vbd.slot = 0;
	vbd.input_rate = SDL_GPU_VERTEXINPUTRATE_VERTEX;
	vbd.pitch = 28;
	SDL_GPUColorTargetDescription color{};
	color.format = format;
	if (!lines || !depth)
	{
		SDL_GPUColorTargetBlendState b{};
		b.enable_blend = true;
		b.enable_color_write_mask = true;
		b.color_write_mask = SDL_GPU_COLORCOMPONENT_R | SDL_GPU_COLORCOMPONENT_G | SDL_GPU_COLORCOMPONENT_B | SDL_GPU_COLORCOMPONENT_A;
		b.color_blend_op = SDL_GPU_BLENDOP_ADD;
		b.alpha_blend_op = SDL_GPU_BLENDOP_ADD;
		b.src_color_blendfactor = SDL_GPU_BLENDFACTOR_SRC_ALPHA;
		b.dst_color_blendfactor = SDL_GPU_BLENDFACTOR_ONE_MINUS_SRC_ALPHA;
		b.src_alpha_blendfactor = SDL_GPU_BLENDFACTOR_ONE;
		b.dst_alpha_blendfactor = SDL_GPU_BLENDFACTOR_ONE_MINUS_SRC_ALPHA;
		color.blend_state = b;
	}
	SDL_GPUGraphicsPipelineCreateInfo pi{};
	pi.vertex_shader = vs;
	pi.fragment_shader = fs;
	pi.primitive_type = lines ? SDL_GPU_PRIMITIVETYPE_LINELIST : SDL_GPU_PRIMITIVETYPE_TRIANGLELIST;
	pi.rasterizer_state.fill_mode = SDL_GPU_FILLMODE_FILL;
	pi.rasterizer_state.cull_mode = SDL_GPU_CULLMODE_NONE;
	pi.rasterizer_state.front_face = SDL_GPU_FRONTFACE_CLOCKWISE;
	if (lines && depth)
	{
		pi.rasterizer_state.enable_depth_bias = true;
		pi.rasterizer_state.depth_bias_constant_factor = -2.f;
		pi.rasterizer_state.depth_bias_slope_factor = -1.f;
	}
	pi.multisample_state.sample_count = SDL_GPU_SAMPLECOUNT_1;
	pi.depth_stencil_state.enable_depth_test = depth;
	pi.depth_stencil_state.enable_depth_write = depth && writeDepth;
	pi.depth_stencil_state.compare_op = lines ? SDL_GPU_COMPAREOP_LESS_OR_EQUAL : SDL_GPU_COMPAREOP_LESS;
	pi.target_info.num_color_targets = 1;
	pi.target_info.color_target_descriptions = &color;
	pi.target_info.has_depth_stencil_target = true;
	pi.target_info.depth_stencil_format = SDL_GPU_TEXTUREFORMAT_D32_FLOAT;
	pi.vertex_input_state.num_vertex_buffers = 1;
	pi.vertex_input_state.vertex_buffer_descriptions = &vbd;
	pi.vertex_input_state.num_vertex_attributes = 2;
	pi.vertex_input_state.vertex_attributes = attrs;
	return GpuPipeline::create(device, pi);
}

bool DebugRenderer::init(SDL_GPUDevice* device, SDL_GPUTextureFormat color)
{
	if (!device)
		return false;
	if (m_ready && m_device == device && m_format == color)
		return true;
	if (m_device != device) shutdown();
	m_ready = false;
	m_device = device;
	m_format = color;
	const auto* stages = PipelineCache::get().pass(MaterialKind::Debug);
	if (!stages) return false;
	m_vs = stages->vs;
	m_fs = stages->fs;
	if (!m_vs || !m_fs)
	{
		LOG_ERROR("debug shader: {}", SDL_GetError());
		return false;
	}
	m_gridPipe = makePipe(device, color, m_vs->handle(), m_fs->handle(), false, true, false);
	m_line = makePipe(device, color, m_vs->handle(), m_fs->handle(), true, true);
	m_lineNoDepth = makePipe(device, color, m_vs->handle(), m_fs->handle(), true, false);
	m_tri = makePipe(device, color, m_vs->handle(), m_fs->handle(), false, true);
	m_triNoDepth = makePipe(device, color, m_vs->handle(), m_fs->handle(), false, false);
	if (!m_gridPipe || !m_line || !m_lineNoDepth || !m_tri || !m_triNoDepth)
	{
		LOG_ERROR("debug pipeline: {}", SDL_GetError());
		return false;
	}
	m_ready = true;
	return true;
}

void DebugRenderer::shutdown()
{
	clear();
	m_vs = nullptr;
	m_fs = nullptr;
	m_gridPipe = nullptr;
	m_gridVB = nullptr;
	m_line = nullptr;
	m_lineNoDepth = nullptr;
	m_tri = nullptr;
	m_triNoDepth = nullptr;
	m_lineVB = nullptr;
	m_lineNoDepthVB = nullptr;
	m_triVB = nullptr;
	m_triNoDepthVB = nullptr;
	m_device = nullptr;
	m_ready = false;
}

void DebugRenderer::clear()
{
	m_grid.clear();
	m_lines.clear();
	m_linesNoDepth.clear();
	m_tris.clear();
	m_trisNoDepth.clear();
}

void DebugRenderer::push(std::vector<V>& dst, const Vector3& p, const Color& c)
{
	dst.push_back({ p.x, p.y, p.z, c.r, c.g, c.b, c.a });
}

void DebugRenderer::addLine(const Vector3& a, const Vector3& b, const Color& color, bool depthTest)
{
	std::vector<V>& dst = depthTest ? m_lines : m_linesNoDepth;
	push(dst, a, color);
	push(dst, b, color);
}

void DebugRenderer::addTriangle(const Vector3& a, const Vector3& b, const Vector3& c, const Color& color, bool depthTest)
{
	std::vector<V>& dst = depthTest ? m_tris : m_trisNoDepth;
	push(dst, a, color);
	push(dst, b, color);
	push(dst, c, color);
}

void DebugRenderer::addBox(const AABB& box, const Color& color, bool depthTest)
{
	addBox(box.min(), box.max(), color, depthTest);
}

void DebugRenderer::addBox(const Vector3& mn, const Vector3& mx, const Color& color, bool depthTest)
{
	Vector3 c[8] = {
		{ mn.x, mn.y, mn.z }, { mx.x, mn.y, mn.z }, { mx.x, mn.y, mx.z }, { mn.x, mn.y, mx.z },
		{ mn.x, mx.y, mn.z }, { mx.x, mx.y, mn.z }, { mx.x, mx.y, mx.z }, { mn.x, mx.y, mx.z },
	};
	int e[12][2] = {
		{ 0, 1 }, { 1, 2 }, { 2, 3 }, { 3, 0 },
		{ 4, 5 }, { 5, 6 }, { 6, 7 }, { 7, 4 },
		{ 0, 4 }, { 1, 5 }, { 2, 6 }, { 3, 7 },
	};
	for (int i = 0; i < 12; ++i)
		addLine(c[e[i][0]], c[e[i][1]], color, depthTest);
}

void DebugRenderer::addGrid(float half, float step, const Color& color, bool depthTest)
{
	if (step <= 0.f)
		return;
	int n = (int)(half / step) * 2 + 1;
	for (int i = 0; i < n; ++i)
	{
		float t = -half + step * (float)i;
		addLine(Vector3(-half, 0.f, t), Vector3(half, 0.f, t), color, depthTest);
		addLine(Vector3(t, 0.f, -half), Vector3(t, 0.f, half), color, depthTest);
	}
}

void DebugRenderer::addAdaptiveGrid(const Vector3& eye, float range, const Color& color)
{
	if (!(range > 0.f)) return;
	// The plane follows the eye, but the shader evaluates lines in world space.
	m_gridRange = range;
	m_grid.clear();
	const Vector3 a(eye.x - range, 0, eye.z - range), b(eye.x + range, 0, eye.z - range);
	const Vector3 c(eye.x + range, 0, eye.z + range), d(eye.x - range, 0, eye.z + range);
	for (const auto& corner : {a, b, c, a, c, d}) push(m_grid, corner, color);
}

void DebugRenderer::addAxes(float length, bool depthTest)
{
	addLine(Vector3(-length, 0.f, 0.f), Vector3(length, 0.f, 0.f), Color::bytes(200, 40, 40), depthTest);
	addLine(Vector3(0.f, 0.f, 0.f), Vector3(0.f, length, 0.f), Color::bytes(40, 180, 40), depthTest);
	addLine(Vector3(0.f, 0.f, -length), Vector3(0.f, 0.f, length), Color::bytes(40, 80, 200), depthTest);
}

void DebugRenderer::flush(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, std::vector<V>& verts, SDL_GPUGraphicsPipeline* pipe, SharedPtr<GpuBuffer>& buf, bool lines, float gridRange)
{
	if (!m_ready || verts.empty() || !pipe)
	{
		if (!m_persistent)
			verts.clear();
		return;
	}
	buf = GpuBuffer::upload(m_device, verts.data(), (uint32_t)(verts.size() * sizeof(V)), SDL_GPU_BUFFERUSAGE_VERTEX);
	uint32_t n = buf ? (uint32_t)verts.size() : 0;
	if (!m_persistent)
		verts.clear();
	if (!buf || !n)
		return;
	SDL_BindGPUGraphicsPipeline(pass, pipe);
	SDL_GPUBufferBinding vb{ buf->handle(), 0 };
	SDL_BindGPUVertexBuffers(pass, 0, &vb, 1);
	const struct { Matrix mvp; Vector4 grid; } frame{viewProj, {gridRange, 0, 0, 0}};
	SDL_PushGPUVertexUniformData(cmd, 0, &frame, sizeof(frame));
	SDL_DrawGPUPrimitives(pass, n, 1, 0, 0);
	RenderStats::draw(RenderStats::Pass::Debug, n, 1, lines ? RenderStats::Primitive::Lines : RenderStats::Primitive::Triangles);
}

void DebugRenderer::draw(RenderView& renderView, SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket, const RenderItem& item)
{
	if (renderView.phase != MeshPass::Forward) return;
	if (!cmd || !pass)
	{
		if (!m_persistent)
			clear();
		return;
	}
	auto& cache = PipelineCache::get();
	if (!init(cache.device(), cache.format())) return;
	if (bucket == RenderPassKind::Opaque)
	{
		flush(cmd, pass, viewProj, m_grid, m_gridPipe ? m_gridPipe->handle() : nullptr, m_gridVB, false, m_gridRange);
		flush(cmd, pass, viewProj, m_lines, m_line ? m_line->handle() : nullptr, m_lineVB, true);
		flush(cmd, pass, viewProj, m_tris, m_tri ? m_tri->handle() : nullptr, m_triVB, false);
	}
	else
	{
		flush(cmd, pass, viewProj, m_linesNoDepth, m_lineNoDepth ? m_lineNoDepth->handle() : nullptr, m_lineNoDepthVB, true);
		flush(cmd, pass, viewProj, m_trisNoDepth, m_triNoDepth ? m_triNoDepth->handle() : nullptr, m_triNoDepthVB, false);
	}
}
