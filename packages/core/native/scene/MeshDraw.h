#pragma once
#include "GpuObjects.h"
#include "Light.h"
#include "Mesh.h"
#include "RenderStats.h"
#include "StandardMaterial.h"
#include <cglm/cglm.h>
#include <cstring>

namespace MeshDraw {
inline void frameBasis(const Matrix& viewProj, const Matrix& world, float* out)
{
	Matrix mvp = viewProj * world;
	mat4 w, inv, invT;
	memcpy(w, world.v, sizeof(w));
	glm_mat4_inv(w, inv);
	glm_mat4_transpose_to(inv, invT);
	memcpy(out, mvp.v, 64);
	memcpy(out + 16, invT, 64);
}

inline void frameTail(Scene* scene, const Matrix& world, const AABB& box, float* frame)
{
	memcpy(frame + 52, world.v, 64);
	writeObjectLights(scene, box, frame + 68);
}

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
	if (standard && standard->alphaMode == AlphaMode::Opaque) return 0.f;
	return fade ? (10.f / 255.f) : material.alphaRef;
}

inline SDL_GPUTexture* colorTexture(const Material& material, const StandardMaterial* standard, const Material& fallback)
{
	if (standard && standard->baseColorTexture) return standard->baseColorTexture->handle();
	return (material.map ? material.map : fallback.map)->handle();
}

inline void setColor(float* frame, const Material& material, const StandardMaterial* standard)
{
	const auto& color = standard ? standard->baseColor : material.color;
	frame[48] = color.r;
	frame[49] = color.g;
	frame[50] = color.b;
	frame[51] = color.a;
}

inline void recordDraw(RenderPassKind bucket, const SubMesh& subMesh, const Material& material, uint32_t instances)
{
	RenderStats::draw(bucket == RenderPassKind::Opaque ? RenderStats::Pass::Opaque : RenderStats::Pass::Transparent,
		subMesh.count, instances, material.wireframe ? RenderStats::Primitive::Lines : RenderStats::Primitive::Triangles);
}
}
