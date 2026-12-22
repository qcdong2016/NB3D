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

void StaticMeshRenderer::draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket)
{
	drawMesh(cmd, pass, viewProj, bucket);
	if (m_lodCoverage < 1.f && transitionMesh()) drawMesh(cmd, pass, viewProj, bucket, nullptr, 0, 1, true);
}

bool StaticMeshRenderer::canInstance(const Mesh* mesh) const
{
	if (!m_instancing || !getNode() || !mesh || !mesh->vb || !mesh->ib || m_opacity < 0.999f) return false;
	if (m_materials.empty()) return true;
	// A batch uses one pipeline and material for every instance.
	const auto* assigned = material(0);
	return mesh->subMeshCount() == 1 && assigned && assigned->kind == MaterialKind::Lit &&
		assigned->depthWrite && renderPass(assigned) == RenderPassKind::Opaque;
}

uint32_t StaticMeshRenderer::drawMesh(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj,
	RenderPassKind bucket, SDL_GPUBuffer* instances, uint32_t offset, uint32_t count, bool secondary)
{
	auto* mesh = secondary ? transitionMesh() : renderMesh();
	auto* node = getNode();
	auto* scene = getScene();
	auto* pipelines = scene ? scene->getPipelineCache() : nullptr;
	if (!node || !pipelines || !mesh || !mesh->vb || !mesh->ib) return 0;
	ZoneScopedN("Static");

	if (!pipelines->ready()) return 0;
	const bool shadow = scene->shadows().casting();
	const bool twoSided = shadow && getShadowCastingMode() == ShadowCastingMode::TwoSided;
	const auto& fallback = pipelines->defaultMaterial();
	const auto& layout = mesh->layout();
	Matrix world;
	MeshDraw::Frame frame{};
	const bool fading = m_lodCoverage < 1.f;
	SDL_GPUGraphicsPipeline* instancePipeline = nullptr;
	if (instances)
	{
		instancePipeline = pipelines->get(effectiveMaterial(0, fallback), layout, kLit, 4, false, true, true, fading, shadow || scene->picking(), twoSided);
		if (!instancePipeline) return 0;
		memcpy(frame, viewProj.v, sizeof(viewProj.v));
	}
	else
	{
		world = node->worldMatrix();
		MeshDraw::frameBasis(viewProj, world, frame);
		MeshDraw::frameTail(scene, world, mesh->bounds().transform(world), node->layer(), frame);
	}

	const float coverage = secondary ? -m_lodCoverage : m_lodCoverage;
	uint32_t draws = 0;
	for (int slot = 0; slot < mesh->subMeshCount(); ++slot)
	{
		const auto& subMesh = mesh->subMeshes[slot];
		const auto& material = effectiveMaterial(slot, fallback);
		if (!subMesh.count || renderPass(&material) != bucket) continue;
		const bool water = material.kind == MaterialKind::Water;
		if (water && (shadow || !material.map2)) continue;
		const bool blend = bucket == RenderPassKind::Transparent;
		auto* pipe = instancePipeline ? instancePipeline : pipelines->get(material, layout, water ? kWater : kLit,
			water ? 3u : 4u, blend, material.depthWrite && (!blend || scene->litAlphaDepth()), false, fading, shadow || scene->picking(), twoSided);
		if (!pipe) continue;
		SDL_BindGPUGraphicsPipeline(pass, pipe);
		if (!draws)
		{
			MeshDraw::bindGeometry(pass, *mesh);
			if (instances)
			{
				SDL_BindGPUVertexStorageBuffers(pass, 0, &instances, 1);
				SDL_BindGPUFragmentStorageBuffers(pass, 0, &instances, 1);
			}
		}
		auto* sampler = (material.sampler ? material.sampler : fallback.sampler)->handle();
		if (water)
		{
			const struct { Matrix mvp, world; Vector4 time; } vertex{
				viewProj * world, world, {float(SDL_GetTicks()) / 1000.f, 0, 0, 0}};
			const float pickId = scene->picking() ? scene->pickId(node) : 0.f;
			const struct { FogUniforms fog; Vector4 fade; } fragment{scene->fog(), {coverage, pickId, 0, 0}};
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
			MeshDraw::setColor(frame, material, standard);
			frame[32] = MeshDraw::alphaReference(material, standard, m_opacity < 0.999f);
			frame[33] = m_opacity * frame[51];
			if (fading && !instances) frame[35] = coverage;
			memcpy(frame + 34, &offset, sizeof(offset));
			MeshDraw::pushFrame(cmd, frame, material, standard, *scene, *this);
			SDL_GPUTextureSamplerBinding textures[6]{{MeshDraw::colorTexture(material, standard, fallback), sampler}};
			if (material.kind == MaterialKind::Layered)
			{
				const auto* layers = dynamic_cast<const LayeredMaterial*>(&material);
				if (!layers) continue;
				for (size_t i = 0; i < layers->textures.size(); ++i)
				{
					const auto& map = layers->textures[i];
					textures[i + 1] = {map ? map->handle() : fallback.map->handle(), sampler};
				}
				SDL_PushGPUFragmentUniformData(cmd, 1, layers->tintScale.data(), sizeof(layers->tintScale));
			}
			MeshDraw::bindTextures(pass, textures, material, standard, fallback, *scene);
		}
		SDL_DrawGPUIndexedPrimitives(pass, subMesh.count, count, subMesh.first, 0, 0);
		if (!scene->picking()) MeshDraw::recordDraw(bucket, subMesh, material, count, shadow);
		++draws;
	}
	return draws;
}
