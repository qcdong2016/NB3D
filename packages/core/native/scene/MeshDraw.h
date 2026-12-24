#pragma once
#include "GpuObjects.h"
#include "Light.h"
#include "MeshRenderer.h"
#include "Scene.h"
#include "Mesh.h"
#include "RenderStats.h"
#include "StandardMaterial.h"
#include <SDL3/SDL_timer.h>
#include <cglm/cglm.h>
#include <algorithm>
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

inline void frameTail(Scene* scene, const Matrix& world, const AABB& box, int layer, float* frame)
{
	memcpy(frame + 52, world.v, 64);
	if (!scene->picking() && !scene->shadows().casting()) writeObjectLights(scene, box, layer, frame + 68);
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

// FrameCB has a common lighting block followed by optional project surface uniforms.
constexpr size_t FogOffset = 132;
constexpr size_t ShadowOffset = FogOffset + sizeof(FogUniforms) / sizeof(float);
constexpr size_t ExtraLights = ShadowOffset + sizeof(ShadowUniforms) / sizeof(float);
constexpr size_t LightingFloats = ExtraLights + (MaxDirectionalLights - 1) * 8;
constexpr size_t SurfaceParameters = LightingFloats + 4;
constexpr size_t EnvironmentColors = SurfaceParameters + 16;
constexpr size_t TextureFlags = EnvironmentColors + 12;
using Frame = float[TextureFlags + 4];

inline void pushFrame(SDL_GPUCommandBuffer* cmd, Frame& frame, const Material& material, const StandardMaterial* standard, const Scene& scene, const MeshRenderer& renderer)
{
	if (!scene.picking() && !scene.shadows().casting())
	{
		const float* lights = scene.gpuLight(renderer.getNode()->layer());
		memcpy(frame + 36, lights, 12 * sizeof(float));
		memcpy(frame + ExtraLights, lights + 12, (MaxDirectionalLights - 1) * 8 * sizeof(float));
	}
	frame[39] = scene.shadows().casting() ? -1.f : renderer.receiveShadows ? 1.f : 0.f;
	if (scene.picking())
	{
		frame[39] = -2.f;
		frame[68] = scene.pickId(renderer.getNode());
	}
	memcpy(frame + ShadowOffset, &scene.shadows().uniforms(), sizeof(ShadowUniforms));
	memcpy(frame + FogOffset, &scene.fog(), sizeof(FogUniforms));
	Uint32 bytes = LightingFloats * sizeof(float);
	if (material.kind == MaterialKind::Lit)
	{
		bytes = sizeof(frame);
		const auto& eye = scene.Eye();
		auto* surface = frame + LightingFloats;
		surface[0] = eye.x;
		surface[1] = eye.y;
		surface[2] = eye.z;
		surface[3] = float(SDL_GetTicks()) * 0.001f;
		const auto& colors = scene.environmentColors();
		memcpy(frame + EnvironmentColors, colors.data(), sizeof(colors));
		if (standard)
		{
			memcpy(frame + SurfaceParameters, standard->parameters.data(), sizeof(standard->parameters));
			for (size_t i = 0; i < standard->textures.size(); ++i)
				frame[TextureFlags + i] = standard->textures[i] ? 1.f : 0.f;
		}
		else
		{
			std::fill_n(frame + SurfaceParameters, 16, 0.f);
			std::fill_n(frame + TextureFlags, 4, 0.f);
		}
	}
	SDL_PushGPUVertexUniformData(cmd, 0, frame, bytes);
	SDL_PushGPUFragmentUniformData(cmd, 0, frame, bytes);
}

inline void bindTextures(SDL_GPURenderPass* pass, SDL_GPUTextureSamplerBinding (&textures)[6],
	const Material& material, const StandardMaterial* standard, const Material& fallback, const Scene& scene)
{
	const Uint32 count = material.kind == MaterialKind::Layered ? 5 : bindSurfaceTextures(textures, standard, fallback);
	textures[count] = scene.shadows().binding(textures[0]);
	SDL_BindGPUFragmentSamplers(pass, 0, textures, count + 1);
}

inline void setColor(float* frame, const Material& material, const StandardMaterial* standard)
{
	const auto& color = standard ? standard->baseColor : material.color;
	frame[48] = color.r;
	frame[49] = color.g;
	frame[50] = color.b;
	frame[51] = color.a;
}

inline void recordDraw(RenderPassKind bucket, const SubMesh& subMesh, const Material& material, uint32_t instances, bool shadow)
{
	RenderStats::draw(shadow ? RenderStats::Pass::Shadow : bucket == RenderPassKind::Opaque ? RenderStats::Pass::Opaque : RenderStats::Pass::Transparent,
		subMesh.count, instances, material.wireframe ? RenderStats::Primitive::Lines : RenderStats::Primitive::Triangles);
}
}
