#include "Renderer.h"
#include "StaticMeshRenderer.h"
#include "MeshDraw.h"
#include "LayeredMaterial.h"
#include "PipelineCache.h"
#include "Scene.h"
#include <SDL3/SDL.h>
#include <cstring>
#include <tracy/Tracy.hpp>

namespace {
const VertexBind kLit[] = {
	{ VertexAttr::Position, 0 }, { VertexAttr::Normal, 1 }, { VertexAttr::Uv0, 2 }, { VertexAttr::Color, 3 },
};
const VertexBind kWater[] = {
	{ VertexAttr::Position, 0 }, { VertexAttr::Uv0, 1 }, { VertexAttr::Uv1, 2 },
};
}

AABB StaticMeshRenderer::localBounds() const
{
	return m_mesh ? m_mesh->bounds() : AABB();
}

RenderPassKind StaticMeshRenderer::renderPass(const Material* material) const
{
	return m_opacity < 0.999f ? RenderPassKind::Transparent : MeshRenderer::renderPass(material);
}

void StaticMeshRenderer::draw(RenderView& renderView, SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket, const RenderItem& item)
{
	drawMesh(renderView, cmd, pass, viewProj, bucket, item);
}

bool StaticMeshRenderer::canInstance(const RenderItem& item) const
{
	return m_instancing && item.mesh && item.mesh->vb && item.mesh->ib &&
		(!item.material || (item.material->kind == MaterialKind::Lit && item.material->depthWrite));
}

uint32_t StaticMeshRenderer::drawMesh(RenderView& renderView, SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj,
	RenderPassKind bucket, const RenderItem& item, SDL_GPUBuffer* instances, uint32_t offset, uint32_t count)
{
	auto* mesh = item.mesh;
	auto* node = getNode();
	auto* pipelines = &PipelineCache::get();
	if (!node || !mesh || !mesh->vb || !mesh->ib) return 0;
	ZoneScopedN("Static");

	if (!pipelines->ready()) return 0;
	const bool shadow = renderView.phase == MeshPass::Shadow;
	const bool twoSided = shadow && getShadowCastingMode() == ShadowCastingMode::TwoSided;
	const auto& fallback = pipelines->defaultMaterial();
	const auto& layout = mesh->layout();
	Matrix world;
	MeshDraw::Frame frame{};
	const bool fading = m_lodCoverage < 1.f;
	SDL_GPUGraphicsPipeline* instancePipeline = nullptr;
	if (instances)
	{
		instancePipeline = pipelines->get(effectiveMaterial(item.slot, fallback), layout, kLit, 4, false, true, true, fading, renderView.phase, twoSided);
		if (!instancePipeline) return 0;
		frame.mvp = viewProj;
	}
	else
	{
		world = node->worldMatrix();
		frame.mvp = viewProj * world;
		frame.world = world;
	}

	const float coverage = item.secondary ? -m_lodCoverage : m_lodCoverage;
	const int slot = item.slot;
	const auto& subMesh = mesh->subMeshes[slot];
	const auto& material = effectiveMaterial(slot, fallback);
	if ((renderView.phase == MeshPass::DepthNormal || renderView.phase == MeshPass::Motion) && (!material.depthWrite || !material.depthTest || material.kind == MaterialKind::Water)) return 0;
	if (!subMesh.count || renderPass(&material) != bucket) return 0;
	const bool water = material.kind == MaterialKind::Water;
	if (water && (shadow || !material.map2)) return 0;
	const bool blend = bucket == RenderPassKind::Transparent;
	auto* pipe = instancePipeline ? instancePipeline : pipelines->get(material, layout, water ? kWater : kLit,
		water ? 3u : 4u, blend, material.depthWrite, false, fading, renderView.phase, twoSided);
	if (!pipe) return 0;
	SDL_BindGPUGraphicsPipeline(pass, pipe);
	MeshDraw::bindGeometry(pass, *mesh);
	if (instances) SDL_BindGPUVertexStorageBuffers(pass, 0, &instances, 1);
	if (renderView.phase == MeshPass::Motion)
	{
		const Matrix previous = renderView.previousVP * renderView.motion.at(this).previous;
		SDL_PushGPUVertexUniformData(cmd, 1, previous.v, sizeof(previous.v));
	}
	auto* sampler = (material.sampler ? material.sampler : fallback.sampler)->handle();
	if (water)
	{
		const struct { Matrix mvp, world; Vector4 time; } vertex{
			viewProj * world, world, {float(SDL_GetTicks()) / 1000.f, 0, 0, 0}};
		const float pickId = renderView.picking() ? renderView.pickId(node) : 0.f;
		const struct { FogUniforms fog; Vector4 fade; } fragment{renderView.data.fog, {coverage, pickId, 0, 0}};
		SDL_PushGPUFragmentUniformData(cmd, 0, &fragment, sizeof(fragment));
		SDL_PushGPUVertexUniformData(cmd, 0, &vertex, sizeof(vertex));
		const SDL_GPUTextureSamplerBinding textures[] = {
			{ MeshDraw::colorTexture(material, nullptr, fallback), sampler }, { material.map2->handle(), sampler },
		};
		SDL_BindGPUFragmentSamplers(pass, 0, textures, 2);
	}
	else
	{
		const auto* standard = dynamic_cast<const StandardMaterial*>(&material);
		frame.alphaRef = MeshDraw::alphaReference(material, standard, m_opacity < 0.999f);
		frame.opacity = m_opacity;
		frame.coverage = coverage;
		frame.offset = offset;
		MeshDraw::pushFrame(cmd, frame, material, standard, renderView, *this, bucket);
		SDL_GPUTextureSamplerBinding textures[8]{{MeshDraw::colorTexture(material, standard, fallback), sampler}};
		if (material.kind == MaterialKind::Layered)
		{
			const auto* layers = dynamic_cast<const LayeredMaterial*>(&material);
			if (!layers) return 0;
			for (size_t i = 0; i < layers->textures.size(); ++i)
			{
				const auto& map = layers->textures[i];
				textures[i + 1] = {map ? map->handle() : fallback.map->handle(), sampler};
			}
			SDL_PushGPUFragmentUniformData(cmd, 2, layers->tintScale.data(), sizeof(layers->tintScale));
		}
		MeshDraw::bindTextures(pass, textures, material, standard, fallback, renderView);
	}
	SDL_DrawGPUIndexedPrimitives(pass, subMesh.count, count, subMesh.first, 0, 0);
	if (!renderView.picking()) MeshDraw::recordDraw(bucket, subMesh, material, count, renderView.phase);
	return 1;
}
