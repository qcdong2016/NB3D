#include "MeshDrawable.h"
#include "RenderStats.h"
#include "SkinMeshDrawable.h"
#include "Scene.h"
#include "GpuObjects.h"
#include "Light.h"
#include "PipelineCache.h"
#include <SDL3/SDL.h>
#include <cglm/cglm.h>
#include <cstring>
#include <tracy/Tracy.hpp>

static void frameBasis(const Matrix& viewProj, const Matrix& world, float* out)
{
	Matrix mvp = viewProj * world;
	mat4 w, inv, invT;
	memcpy(w, world.v, sizeof(w));
	glm_mat4_inv(w, inv);
	glm_mat4_transpose_to(inv, invT);
	memcpy(out, mvp.v, 64);
	memcpy(out + 16, invT, 64);
}

static void frameTail(Scene* scene, const Matrix& world, const AABB& box, float* frame)
{
	memcpy(frame + 52, world.v, 64);
	writeObjectLights(scene, box, frame + 68);
}

AABB InstancedMeshDrawable::localBounds() const
{
	return m_mesh ? m_mesh->bounds() : AABB();
}

static void syncMeshDrawable(Drawable& drawable, const Mesh* mesh)
{
	uint8_t mask = 0;
	if (mesh)
	{
		for (const Primitive& p : mesh->primitives)
		{
			if (p.material < 0 || p.material >= (int)mesh->materials.size())
				continue;
			const Material* mat = mesh->materials[p.material];
			if (mat)
				mask |= uint8_t(1u << uint8_t(mat->pass));
		}
	}
	if (!mask)
	{
		drawable.setDrawable(false);
		return;
	}
	drawable.setPassMask(mask);
	drawable.setDrawable(true);
	if (Scene* scene = drawable.getScene())
		scene->noteMoved(drawable.getNode());
}

void InstancedMeshDrawable::setMesh(Mesh* mesh)
{
	m_mesh = mesh && !mesh->skinned() ? mesh : nullptr;
	syncMeshDrawable(*this, m_mesh.get());
}

void InstancedMeshDrawable::draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket)
{
	drawMesh(cmd, pass, viewProj, bucket);
}

bool InstancedMeshDrawable::canInstance() const
{
	const auto* node = getNode();
	if (!m_instancing || !node || !m_mesh || !m_mesh->vb || !m_mesh->ib ||
		!hasPass(RenderPassKind::Opaque) || m_opacity < 0.999f || node->getComponent<MeshMaterial>())
		return false;
	bool found = false;
	for (const auto& p : m_mesh->primitives)
	{
		if (!p.count || p.material < 0 || p.material >= (int)m_mesh->materials.size())
			continue;
		const Material* mat = m_mesh->materials[p.material];
		if (!mat || mat->pass != RenderPassKind::Opaque || !mat->map || !mat->sampler)
			continue;
		if (mat->kind != MaterialKind::Lit || !mat->depthTest || mat->wireframe)
			return false;
		found = true;
	}
	return found;
}

uint32_t InstancedMeshDrawable::drawMesh(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj,
	RenderPassKind bucket, SDL_GPUBuffer* instances, uint32_t offset, uint32_t count)
{
	Node* node = getNode();
	Scene* scene = getScene();
	if (!scene || !node || !m_mesh || !m_mesh->vb || !m_mesh->ib)
		return 0;
	ZoneScopedN("Static");
	PipelineCache* mp = scene->getPipelineCache();
	MeshMaterial* mm = node->getComponent<MeshMaterial>();
	StandardMaterial* sm = mm ? mm->material.get() : nullptr;
	if (sm && sm->alphaMode == AlphaMode::Blend)
	{
		uint8_t bit = (uint8_t)(1u << (uint8_t)RenderPassKind::Transparent);
		if ((passMask() & bit) == 0)
			setPassMask(passMask() | bit);
	}
	const bool fade = m_opacity < 0.999f;
	if (fade && bucket != RenderPassKind::Transparent)
		return 0;
	bool bound = false;
	float frame[132]{};
	frame[48] = frame[49] = frame[50] = frame[51] = 1.f;
	memcpy(frame + 36, scene->gpuLight(), 12 * sizeof(float));
	const auto layout = m_mesh->layout();
	static const VertexBind kLit[] = {
		{ VertexAttr::Position, 0 }, { VertexAttr::Normal, 1 }, { VertexAttr::Uv0, 2 }, { VertexAttr::Color, 3 },
	};
	static const VertexBind kWater[] = {
		{ VertexAttr::Position, 0 }, { VertexAttr::Uv0, 1 }, { VertexAttr::Uv1, 2 },
	};
	Matrix world;
	if (instances)
	{
		// Validate every pipeline before drawing so failure can fall back for the entire batch.
		for (const auto& p : m_mesh->primitives)
		{
			if (!p.count || p.material < 0 || p.material >= (int)m_mesh->materials.size())
				continue;
			Material* mat = m_mesh->materials[p.material];
			if (!mat || mat->pass != bucket || !mat->map || !mat->sampler)
				continue;
			mat->transparent = false;
			mat->depthWrite = true;
			if (!mp || !mp->get(mat, layout, kLit, 4, true)) return 0;
		}
		memcpy(frame, viewProj.v, sizeof(viewProj.v));
	}
	else
	{
		world = node->worldMatrix();
		frameBasis(viewProj, world, frame);
		frameTail(scene, world, m_mesh->bounds().transform(world), frame);
	}
	uint32_t draws = 0;
	for (const Primitive& p : m_mesh->primitives)
	{
		if (p.material < 0 || p.material >= (int)m_mesh->materials.size() || !p.count)
			continue;
		Material* mat = m_mesh->materials[p.material];
		if (!mat || !mat->map || !mat->sampler)
			continue;
		if (mat->kind == MaterialKind::Water && !mat->map2)
			continue;
		bool smBlend = sm && sm->alphaMode == AlphaMode::Blend && mat->kind != MaterialKind::Water;
		if (smBlend)
		{
			if (bucket != RenderPassKind::Transparent)
				continue;
		}
		else if (!fade && mat->pass != bucket)
			continue;
		bool blend = fade || smBlend || bucket == RenderPassKind::Transparent;
		mat->transparent = blend;
		mat->depthWrite = !blend || scene->litAlphaDepth();
		if (sm && sm->doubleSided)
			mat->doubleSided = true;

		const bool water = mat->kind == MaterialKind::Water;
		SDL_GPUGraphicsPipeline* pipe = mp ? mp->get(mat, layout, water ? kWater : kLit, water ? 3u : 4u, instances != nullptr) : nullptr;
		if (!pipe)
			continue;
		if (!bound)
		{
			SDL_BindGPUGraphicsPipeline(pass, pipe);
			SDL_GPUBufferBinding vb{ m_mesh->vb->handle(), 0 };
			SDL_GPUBufferBinding ib{ m_mesh->ib->handle(), 0 };
			SDL_BindGPUVertexBuffers(pass, 0, &vb, 1);
			SDL_BindGPUIndexBuffer(pass, &ib, SDL_GPU_INDEXELEMENTSIZE_32BIT);
			if (instances)
			{
				SDL_BindGPUVertexStorageBuffers(pass, 0, &instances, 1);
				SDL_BindGPUFragmentStorageBuffers(pass, 0, &instances, 1);
			}
			bound = true;
		}
		else
			SDL_BindGPUGraphicsPipeline(pass, pipe);
		if (mat->kind == MaterialKind::Water)
		{
			float cb[20]{};
			Matrix mvp = viewProj * world;
			memcpy(cb, mvp.v, 64);
			cb[16] = (float)SDL_GetTicks() / 1000.f;
			SDL_PushGPUVertexUniformData(cmd, 0, cb, sizeof(cb));
			SDL_GPUTextureSamplerBinding samp[2]{};
			samp[0].texture = mat->map->handle();
			samp[0].sampler = mat->sampler->handle();
			samp[1].texture = mat->map2->handle();
			samp[1].sampler = mat->sampler->handle();
			SDL_BindGPUFragmentSamplers(pass, 0, samp, 2);
		}
		else
		{
			float aref = fade ? (10.f / 255.f) : mat->alphaRef;
			float opacity = fade ? m_opacity : 1.f;
			Texture2D* tex = mat->map.get();
			frame[48] = frame[49] = frame[50] = frame[51] = 1.f;
			if (sm)
			{
				frame[48] = sm->baseColor.r;
				frame[49] = sm->baseColor.g;
				frame[50] = sm->baseColor.b;
				opacity *= sm->baseColor.a;
				if (sm->alphaMode == AlphaMode::Mask)
					aref = sm->alphaCutoff;
				else if (sm->alphaMode == AlphaMode::Opaque)
					aref = 0.f;
				if (sm->baseColorTexture)
					tex = sm->baseColorTexture.get();
			}
			frame[32] = aref;
			frame[33] = opacity;
			// Apply the buffer offset in the shader and leave SDL's first_instance at zero.
			memcpy(frame + 34, &offset, sizeof(offset));
			frame[35] = 0.f;
			SDL_PushGPUVertexUniformData(cmd, 0, frame, sizeof(frame));
			SDL_PushGPUFragmentUniformData(cmd, 0, frame, sizeof(frame));
			SDL_GPUTextureSamplerBinding bind{ tex->handle(), mat->sampler->handle() };
			SDL_BindGPUFragmentSamplers(pass, 0, &bind, 1);
		}
		SDL_DrawGPUIndexedPrimitives(pass, p.count, count, p.first, 0, 0);
		RenderStats::draw(bucket == RenderPassKind::Opaque ? RenderStats::Pass::Opaque : RenderStats::Pass::Transparent,
			p.count, count, mat->wireframe ? RenderStats::Primitive::Lines : RenderStats::Primitive::Triangles);
		++draws;
	}
	return draws;
}

AABB SkinMeshDrawable::localBounds() const
{
	return m_mesh ? m_mesh->bounds() : AABB();
}

void SkinMeshDrawable::setMesh(Mesh* mesh)
{
	m_mesh = mesh && mesh->skinned() ? mesh : nullptr;
	syncMeshDrawable(*this, m_mesh.get());
	setInverseBindposes(m_mesh ? m_mesh->inverseBindposes() : nullptr);
}

void SkinMeshDrawable::setInverseBindposes(InverseBindposes* poses)
{
	m_inverseBindposes = poses;
}

void SkinMeshDrawable::setJoints(Node* const* joints, int count)
{
	m_joints.clear();
	if (!joints || count <= 0)
		return;
	m_joints.reserve(count);
	for (int i = 0; i < count; ++i) m_joints.emplace_back(joints[i]);
}

void SkinMeshDrawable::setJoint(int index, Node* node)
{
	if (index < 0)
		return;
	if ((int)m_joints.size() <= index)
		m_joints.resize((size_t)index + 1);
	m_joints[(size_t)index] = node;
}

void SkinMeshDrawable::setTint(float r, float g, float b)
{
	m_tint[0] = r;
	m_tint[1] = g;
	m_tint[2] = b;
}

void SkinMeshDrawable::draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket)
{
	Node* node = getNode();
	Scene* scene = getScene();
	if (!scene || !node || !m_mesh || !m_mesh->vb || !m_mesh->ib)
		return;
	Matrix world = node->worldMatrix();
	ZoneScopedN("Skin");
	PipelineCache* mp = scene->getPipelineCache();
	MeshMaterial* mm = node->getComponent<MeshMaterial>();
	StandardMaterial* sm = mm ? mm->material.get() : nullptr;
	bool blend = m_blendSet ? m_blend : scene->skinBlend(bucket);
	if (sm && sm->alphaMode == AlphaMode::Blend)
	{
		blend = true;
		uint8_t bit = (uint8_t)(1u << (uint8_t)RenderPassKind::Transparent);
		if ((passMask() & bit) == 0)
			setPassMask(passMask() | bit);
		if (bucket != RenderPassKind::Transparent)
			return;
	}
	SDL_GPUGraphicsPipeline* pipe = nullptr;
	Matrix pal[128];
	int nj = (int)m_joints.size();
	int nb = m_inverseBindposes ? (int)m_inverseBindposes->mats.size() : 0;
	int n = nj < nb ? nj : nb;
	if (n > 128)
		n = 128;
	Matrix meshInv = world.inverse();
	for (int i = 0; i < 128; ++i)
		pal[i] = Matrix();
	for (int i = 0; i < n; ++i)
	{
		Matrix jw = m_joints[i] ? m_joints[i]->worldMatrix() : world;
		pal[i] = meshInv * jw * m_inverseBindposes->mats[i];
	}
	float frame[132]{};
	frame[48] = frame[49] = frame[50] = frame[51] = 1.f;
	if (sm)
	{
		frame[48] = sm->baseColor.r;
		frame[49] = sm->baseColor.g;
		frame[50] = sm->baseColor.b;
		frame[51] = sm->baseColor.a;
	}
	memcpy(frame + 36, scene->gpuLight(), 12 * sizeof(float));
	frameBasis(viewProj, world, frame);
	frameTail(scene, world, m_mesh->bounds().transform(world), frame);
	for (const Primitive& p : m_mesh->primitives)
	{
		if (p.material < 0 || p.material >= (int)m_mesh->materials.size() || !p.count)
			continue;
		Material* mat = m_mesh->materials[p.material];
		if (!mat || mat->pass != bucket || !mat->map || !mat->sampler)
			continue;
		if (!pipe)
		{
			mat->transparent = blend;
			mat->depthWrite = true;
			if (sm && sm->doubleSided)
				mat->doubleSided = true;
			const MeshVertexBufferLayout layout = m_mesh->layout();
			static const VertexBind kSkin[] = {
				{ VertexAttr::Position, 0 }, { VertexAttr::Normal, 1 }, { VertexAttr::Uv0, 2 }, { VertexAttr::JointWeight, 3 }, { VertexAttr::JointIndex, 4 },
			};
			pipe = mp ? mp->get(mat, layout, kSkin, 5) : nullptr;
			if (!pipe)
				return;
			SDL_BindGPUGraphicsPipeline(pass, pipe);
			SDL_GPUBufferBinding vb{ m_mesh->vb->handle(), 0 };
			SDL_GPUBufferBinding ib{ m_mesh->ib->handle(), 0 };
			SDL_BindGPUVertexBuffers(pass, 0, &vb, 1);
			SDL_BindGPUIndexBuffer(pass, &ib, SDL_GPU_INDEXELEMENTSIZE_32BIT);
			SDL_PushGPUVertexUniformData(cmd, 1, pal, sizeof(pal));
		}
		float aref = mat->alphaRef;
		Texture2D* tex = mat->map.get();
		if (sm)
		{
			if (sm->alphaMode == AlphaMode::Mask)
				aref = sm->alphaCutoff;
			else if (sm->alphaMode == AlphaMode::Opaque)
				aref = 0.f;
			if (sm->baseColorTexture)
				tex = sm->baseColorTexture.get();
		}
		frame[32] = aref;
		frame[33] = m_tint[0];
		frame[34] = m_tint[1];
		frame[35] = m_tint[2];
		SDL_PushGPUVertexUniformData(cmd, 0, frame, sizeof(frame));
		SDL_PushGPUFragmentUniformData(cmd, 0, frame, sizeof(frame));
		SDL_GPUTextureSamplerBinding bind{ tex->handle(), mat->sampler->handle() };
		SDL_BindGPUFragmentSamplers(pass, 0, &bind, 1);
		SDL_DrawGPUIndexedPrimitives(pass, p.count, 1, p.first, 0, 0);
		RenderStats::draw(bucket == RenderPassKind::Opaque ? RenderStats::Pass::Opaque : RenderStats::Pass::Transparent,
			p.count, 1, mat->wireframe ? RenderStats::Primitive::Lines : RenderStats::Primitive::Triangles);
	}
}
