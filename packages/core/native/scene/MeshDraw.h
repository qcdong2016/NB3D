#pragma once
#include "GpuObjects.h"
#include "Light.h"
#include "MeshRenderer.h"
#include "Renderer.h"
#include "Scene.h"
#include "Mesh.h"
#include "RenderStats.h"
#include "StandardMaterial.h"
#include <SDL3/SDL_timer.h>
#include <cglm/cglm.h>
#include <algorithm>
#include <cstring>

namespace MeshDraw {
inline void bindGeometry(SDL_GPURenderPass* pass, const Mesh& mesh)
{
	const SDL_GPUBufferBinding vb{ mesh.vb->handle(), 0 };
	const SDL_GPUBufferBinding ib{ mesh.ib->handle(), 0 };
	SDL_BindGPUVertexBuffers(pass, 0, &vb, 1);
	SDL_BindGPUIndexBuffer(pass, &ib, SDL_GPU_INDEXELEMENTSIZE_32BIT);
}

inline float alphaReference(const Material& material, const StandardMaterial* standard, bool fade = false)
{
	if (standard && standard->alphaMode == AlphaMode::Mask) return standard->alphaCutoff;
	if (standard && (standard->shader || standard->alphaMode == AlphaMode::Opaque)) return 0.f;
	return fade ? (10.f / 255.f) : material.alphaRef;
}

inline SDL_GPUTexture* colorTexture(const Material& material, const StandardMaterial* standard, const Material& fallback)
{
	if (standard && standard->baseColorTexture) return standard->baseColorTexture->handle();
	return (material.map ? material.map : fallback.map)->handle();
}

inline Uint32 bindSurfaceTextures(SDL_GPUTextureSamplerBinding* bindings, const StandardMaterial* standard,
	const Material& fallback)
{
	if (!standard || !standard->shader) return 1;
	const auto count = standard->shader->textureCount;
	for (Uint32 i = 1; i < count; ++i)
	{
		const auto& texture = standard->textures[i - 1];
		bindings[i] = { texture ? texture->handle() : fallback.map->handle(), bindings[0].sampler };
	}
	return count;
}

// Draw-local values only. View and shadow data are submitted once per pass.
struct Frame
{
	Matrix mvp, world;
	Color baseColor;
	Vector4 eyeTime, tint;
	float alphaRef, opacity, coverage, pickId;
	uint32_t offset, mask, flags;
	MeshPass phase;
	Vector4 parameters[4], hasTexture;
};
static_assert(offsetof(Frame, parameters) == 208);
static_assert(offsetof(Frame, hasTexture) == 272);

inline void pushFrame(SDL_GPUCommandBuffer* cmd, Frame& frame, const Material& material,
	const StandardMaterial* standard, const RenderView& view, const MeshRenderer& renderer, RenderPassKind bucket)
{
	frame.baseColor = linearColor(standard ? standard->baseColor : material.color);
	frame.eyeTime = {view.eye, view.time};
	frame.mask = 1u << renderer.getNode()->layer();
	frame.flags = uint32_t(renderer.receiveShadows) | (bucket == RenderPassKind::Opaque ? 2u : 0u);
	frame.phase = view.phase;
	frame.pickId = view.picking() ? view.pickId(renderer.getNode()) : 0.f;
	if (standard)
	{
		memcpy(frame.parameters, standard->parameters.data(), sizeof(frame.parameters));
		for (size_t i = 0; i < standard->textures.size(); ++i)
			frame.hasTexture.v[i] = standard->textures[i] ? 1.f : 0.f;
	}
	constexpr Uint32 bytes = offsetof(Frame, hasTexture) + sizeof(Vector4);
	SDL_PushGPUVertexUniformData(cmd, 0, &frame, bytes);
	SDL_PushGPUFragmentUniformData(cmd, 0, &frame.baseColor, bytes - offsetof(Frame, baseColor));
}

inline void bindTextures(SDL_GPURenderPass* pass, SDL_GPUTextureSamplerBinding (&textures)[8],
	const Material& material, const StandardMaterial* standard, const Material& fallback, const RenderView& view)
{
	const Uint32 count = material.kind == MaterialKind::Layered ? 5 : bindSurfaceTextures(textures, standard, fallback);
	textures[count] = view.buffers.shadows.binding(textures[0]);
	textures[count + 1] = view.phase == MeshPass::Forward && view.buffers.post.getHasOcclusion() ?
		view.buffers.post.ao() : textures[0];
	textures[count + 2] = view.phase == MeshPass::Forward ? view.buffers.post.environment() : textures[0];
	SDL_BindGPUFragmentSamplers(pass, 0, textures, count + 3);
	view.buffers.clusters.bind(pass);
}

inline void recordDraw(RenderPassKind bucket, const SubMesh& subMesh, const Material& material, uint32_t instances, MeshPass phase)
{
	auto pass = bucket == RenderPassKind::Opaque ? RenderStats::Pass::Opaque : RenderStats::Pass::Transparent;
	if (phase == MeshPass::DepthNormal) pass = RenderStats::Pass::Depth;
	if (phase == MeshPass::Motion) pass = RenderStats::Pass::Motion;
	if (phase == MeshPass::Shadow) pass = RenderStats::Pass::Shadow;
	RenderStats::draw(pass, subMesh.count, instances, material.wireframe ? RenderStats::Primitive::Lines : RenderStats::Primitive::Triangles);
}
}
