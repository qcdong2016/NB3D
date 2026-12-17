#include "StaticMeshRenderer.h"
#include "MeshDraw.h"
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

void StaticMeshRenderer::draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket)
{
	drawMesh(cmd, pass, viewProj, bucket);
}

bool StaticMeshRenderer::canInstance() const
{
	if (!m_instancing || !getNode() || !m_mesh || !m_mesh->vb || !m_mesh->ib || m_opacity < 0.999f) return false;
	if (m_materials.empty()) return true;
	// A batch uses one pipeline and material for every instance.
	const auto* assigned = material(0);
	return m_mesh->subMeshCount() == 1 && assigned && assigned->kind == MaterialKind::Lit &&
		assigned->depthWrite && renderPass(assigned) == RenderPassKind::Opaque;
}

uint32_t StaticMeshRenderer::drawMesh(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj,
	RenderPassKind bucket, SDL_GPUBuffer* instances, uint32_t offset, uint32_t count)
{
	auto* node = getNode();
	auto* scene = getScene();
	auto* pipelines = scene ? scene->getPipelineCache() : nullptr;
	if (!node || !pipelines || !m_mesh || !m_mesh->vb || !m_mesh->ib) return 0;
	ZoneScopedN("Static");

	const auto& fallback = pipelines->defaultMaterial();
	const auto& layout = m_mesh->layout();
	Matrix world;
	float frame[132]{};
	memcpy(frame + 36, scene->gpuLight(), 12 * sizeof(float));
	SDL_GPUGraphicsPipeline* instancePipeline = nullptr;
	if (instances)
	{
		instancePipeline = pipelines->get(effectiveMaterial(0, fallback), layout, kLit, 4, false, true, true);
		if (!instancePipeline) return 0;
		memcpy(frame, viewProj.v, sizeof(viewProj.v));
	}
	else
	{
		world = node->worldMatrix();
		MeshDraw::frameBasis(viewProj, world, frame);
		MeshDraw::frameTail(scene, world, m_mesh->bounds().transform(world), frame);
	}

	uint32_t draws = 0;
	for (int slot = 0; slot < m_mesh->subMeshCount(); ++slot)
	{
		const auto& subMesh = m_mesh->subMeshes[slot];
		const auto& material = effectiveMaterial(slot, fallback);
		if (!subMesh.count || renderPass(&material) != bucket) continue;
		const bool water = material.kind == MaterialKind::Water;
		if (water && !material.map2) continue;
		const bool blend = bucket == RenderPassKind::Transparent;
		auto* pipe = instancePipeline ? instancePipeline : pipelines->get(material, layout, water ? kWater : kLit,
			water ? 3u : 4u, blend, material.depthWrite && (!blend || scene->litAlphaDepth()));
		if (!pipe) continue;
		SDL_BindGPUGraphicsPipeline(pass, pipe);
		if (!draws)
		{
			MeshDraw::bindGeometry(pass, *m_mesh);
			if (instances)
			{
				SDL_BindGPUVertexStorageBuffers(pass, 0, &instances, 1);
				SDL_BindGPUFragmentStorageBuffers(pass, 0, &instances, 1);
			}
		}
		auto* sampler = (material.sampler ? material.sampler : fallback.sampler)->handle();
		if (water)
		{
			float cb[20]{};
			const Matrix mvp = viewProj * world;
			memcpy(cb, mvp.v, 64);
			cb[16] = float(SDL_GetTicks()) / 1000.f;
			SDL_PushGPUVertexUniformData(cmd, 0, cb, sizeof(cb));
			const SDL_GPUTextureSamplerBinding textures[] = {
				{ MeshDraw::colorTexture(material, nullptr, fallback), sampler }, { material.map2->handle(), sampler },
			};
			SDL_BindGPUFragmentSamplers(pass, 0, textures, 2);
		}
		else
		{
			const auto* standard = dynamic_cast<const StandardMaterial*>(&material);
			MeshDraw::setColor(frame, material, standard);
			frame[32] = MeshDraw::alphaReference(material, standard, m_opacity < 0.999f);
			frame[33] = m_opacity * frame[51];
			memcpy(frame + 34, &offset, sizeof(offset));
			SDL_PushGPUVertexUniformData(cmd, 0, frame, sizeof(frame));
			SDL_PushGPUFragmentUniformData(cmd, 0, frame, sizeof(frame));
			const SDL_GPUTextureSamplerBinding texture{ MeshDraw::colorTexture(material, standard, fallback), sampler };
			SDL_BindGPUFragmentSamplers(pass, 0, &texture, 1);
		}
		SDL_DrawGPUIndexedPrimitives(pass, subMesh.count, count, subMesh.first, 0, 0);
		MeshDraw::recordDraw(bucket, subMesh, material, count);
		++draws;
	}
	return draws;
}
