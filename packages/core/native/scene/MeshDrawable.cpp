#include "MeshDrawable.h"
#include "RenderStats.h"
#include "SkinMeshDrawable.h"
#include "StandardMaterial.h"
#include "Scene.h"
#include "GpuObjects.h"
#include "Light.h"
#include "PipelineCache.h"
#include <SDL3/SDL.h>
#include <cglm/cglm.h>
#include <algorithm>
#include <cstring>
#include <iterator>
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

void MeshRenderer::assignMesh(Mesh* mesh)
{
	m_mesh = mesh;
	refreshRenderPasses();
	setDrawable(mesh && !mesh->subMeshes.empty());
	if (auto* scene = getScene()) scene->noteMoved(getNode());
}

void MeshRenderer::assignMaterial(int slot, Material* material)
{
	if (slot < 0) return;
	const auto index = size_t(slot);
	if (index >= m_materials.size())
	{
		if (!material) return;
		m_materials.resize(index + 1);
	}
	m_materials[index] = material;
	while (!m_materials.empty() && !m_materials.back()) m_materials.pop_back();
	refreshRenderPasses();
}

Material* MeshRenderer::assignedMaterial(int slot) const
{
	return slot >= 0 && size_t(slot) < m_materials.size() ? m_materials[slot].get() : nullptr;
}

std::vector<Material*> MeshRenderer::getMaterials() const
{
	std::vector<Material*> materials(std::max(m_materials.size(), size_t(m_mesh ? m_mesh->subMeshCount() : 0)));
	for (size_t i = 0; i < m_materials.size(); ++i)
		materials[i] = m_materials[i].get();
	return materials;
}

void MeshRenderer::setMaterials(const std::vector<Material*>& materials)
{
	std::vector<SharedPtr<Material>> next(materials.begin(), materials.end());
	while (!next.empty() && !next.back()) next.pop_back();
	m_materials.swap(next);
	refreshRenderPasses();
}

const Material& MeshRenderer::effectiveMaterial(int slot, const Material& fallback) const
{
	const auto* material = assignedMaterial(slot);
	return material ? *material : fallback;
}

RenderPassKind MeshRenderer::renderPass(const Material* material) const
{
	const auto* standard = dynamic_cast<const StandardMaterial*>(material);
	if (standard && standard->alphaMode == AlphaMode::Blend) return RenderPassKind::Transparent;
	return material ? material->pass : RenderPassKind::Opaque;
}

void MeshRenderer::refreshRenderPasses()
{
	if (!m_mesh) return;
	uint8_t mask = 0;
	for (int slot = 0; slot < m_mesh->subMeshCount(); ++slot)
		mask |= 1u << uint8_t(renderPass(assignedMaterial(slot)));
	setPassMask(mask);
}

void InstancedMeshDrawable::setMesh(Mesh* mesh)
{
	assignMesh(mesh && !mesh->skinned() ? mesh : nullptr);
}

RenderPassKind InstancedMeshDrawable::renderPass(const Material* material) const
{
	return m_opacity < 0.999f ? RenderPassKind::Transparent : MeshRenderer::renderPass(material);
}

void InstancedMeshDrawable::draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket)
{
	drawMesh(cmd, pass, viewProj, bucket);
}

bool InstancedMeshDrawable::canInstance() const
{
	return m_instancing && getNode() && m_mesh && m_mesh->vb && m_mesh->ib &&
		m_materials.empty() && m_opacity >= 0.999f;
}

namespace {
const VertexBind kLit[] = {
	{ VertexAttr::Position, 0 }, { VertexAttr::Normal, 1 }, { VertexAttr::Uv0, 2 }, { VertexAttr::Color, 3 },
};
const VertexBind kWater[] = {
	{ VertexAttr::Position, 0 }, { VertexAttr::Uv0, 1 }, { VertexAttr::Uv1, 2 },
};
const VertexBind kSkin[] = {
	{ VertexAttr::Position, 0 }, { VertexAttr::Normal, 1 }, { VertexAttr::Uv0, 2 }, { VertexAttr::JointWeight, 3 }, { VertexAttr::JointIndex, 4 },
};

void bindGeometry(SDL_GPURenderPass* pass, const Mesh& mesh)
{
	const SDL_GPUBufferBinding vb{ mesh.vb->handle(), 0 };
	const SDL_GPUBufferBinding ib{ mesh.ib->handle(), 0 };
	SDL_BindGPUVertexBuffers(pass, 0, &vb, 1);
	SDL_BindGPUIndexBuffer(pass, &ib, SDL_GPU_INDEXELEMENTSIZE_32BIT);
}

float alphaReference(const Material& material, const StandardMaterial* standard, bool fade = false)
{
	if (standard && standard->alphaMode == AlphaMode::Mask) return standard->alphaCutoff;
	if (standard && standard->alphaMode == AlphaMode::Opaque) return 0.f;
	return fade ? (10.f / 255.f) : material.alphaRef;
}

SDL_GPUTexture* colorTexture(const Material& material, const StandardMaterial* standard, const Material& fallback)
{
	if (standard && standard->baseColorTexture) return standard->baseColorTexture->handle();
	return (material.map ? material.map : fallback.map)->handle();
}

void setColor(float* frame, const Material& material, const StandardMaterial* standard)
{
	const auto& color = standard ? standard->baseColor : material.color;
	frame[48] = color.r;
	frame[49] = color.g;
	frame[50] = color.b;
	frame[51] = color.a;
}

void recordDraw(RenderPassKind bucket, const SubMesh& subMesh, const Material& material, uint32_t instances)
{
	RenderStats::draw(bucket == RenderPassKind::Opaque ? RenderStats::Pass::Opaque : RenderStats::Pass::Transparent,
		subMesh.count, instances, material.wireframe ? RenderStats::Primitive::Lines : RenderStats::Primitive::Triangles);
}
}

uint32_t InstancedMeshDrawable::drawMesh(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj,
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
		instancePipeline = pipelines->get(fallback, layout, kLit, 4, false, true, true);
		if (!instancePipeline) return 0;
		memcpy(frame, viewProj.v, sizeof(viewProj.v));
	}
	else
	{
		world = node->worldMatrix();
		frameBasis(viewProj, world, frame);
		frameTail(scene, world, m_mesh->bounds().transform(world), frame);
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
			bindGeometry(pass, *m_mesh);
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
				{ colorTexture(material, nullptr, fallback), sampler }, { material.map2->handle(), sampler },
			};
			SDL_BindGPUFragmentSamplers(pass, 0, textures, 2);
		}
		else
		{
			const auto* standard = dynamic_cast<const StandardMaterial*>(&material);
			setColor(frame, material, standard);
			frame[32] = alphaReference(material, standard, m_opacity < 0.999f);
			frame[33] = m_opacity * frame[51];
			memcpy(frame + 34, &offset, sizeof(offset));
			SDL_PushGPUVertexUniformData(cmd, 0, frame, sizeof(frame));
			SDL_PushGPUFragmentUniformData(cmd, 0, frame, sizeof(frame));
			const SDL_GPUTextureSamplerBinding texture{ colorTexture(material, standard, fallback), sampler };
			SDL_BindGPUFragmentSamplers(pass, 0, &texture, 1);
		}
		SDL_DrawGPUIndexedPrimitives(pass, subMesh.count, count, subMesh.first, 0, 0);
		recordDraw(bucket, subMesh, material, count);
		++draws;
	}
	return draws;
}

AABB SkinMeshDrawable::localBounds() const
{
	return m_mesh ? m_mesh->bounds() : AABB();
}

void SkinMeshDrawable::onSceneSet(Scene* scene)
{
	if (auto* previous = getScene()) previous->removeSkinnedDrawable(this);
	Drawable::onSceneSet(scene);
	if (scene) scene->addSkinnedDrawable(this);
}

AABB SkinMeshDrawable::worldBounds() const
{
	const auto box = localBounds();
	if (!box.valid() || !m_skeleton || m_mesh->jointCount() != m_skeleton->jointCount()) return Drawable::worldBounds();
	AABB result;
	const int count = std::min(jointCount(), m_skeleton->jointCount());
	for (int i = 0; i < count; ++i)
	{
		const auto* joint = m_joints[i].get();
		if (!joint) continue;
		const auto bound = box.transform(joint->worldMatrix() * m_skeleton->inverseBind(i));
		if (bound.valid())
		{
			result.include(bound.min());
			result.include(bound.max());
		}
	}
	return result.valid() ? result : Drawable::worldBounds();
}

void SkinMeshDrawable::setMesh(Mesh* mesh)
{
	assignMesh(mesh && mesh->skinned() ? mesh : nullptr);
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
	auto* node = getNode();
	auto* scene = getScene();
	auto* pipelines = scene ? scene->getPipelineCache() : nullptr;
	if (!node || !pipelines || !m_mesh || !m_mesh->vb || !m_mesh->ib) return;
	ZoneScopedN("Skin");
	const auto& fallback = pipelines->defaultMaterial();
	Matrix palette[Skeleton::maxJoints];
	if (!m_skeleton || !m_skeleton->jointCount() || m_mesh->jointCount() != m_skeleton->jointCount() ||
		jointCount() != m_skeleton->jointCount()) return;
	for (int i = 0; i < jointCount(); ++i)
	{
		const auto* joint = m_joints[i].get();
		if (!joint) return;
		palette[i] = joint->worldMatrix() * m_skeleton->inverseBind(i);
	}

	float frame[132]{};
	memcpy(frame + 36, scene->gpuLight(), 12 * sizeof(float));
	const Matrix world = Matrix::identity();
	frameBasis(viewProj, world, frame);
	frameTail(scene, world, worldBounds(), frame);
	bool bound = false;
	for (int slot = 0; slot < m_mesh->subMeshCount(); ++slot)
	{
		const auto& subMesh = m_mesh->subMeshes[slot];
		const auto& material = effectiveMaterial(slot, fallback);
		if (!subMesh.count || material.kind != MaterialKind::Lit || renderPass(&material) != bucket) continue;
		const auto* standard = dynamic_cast<const StandardMaterial*>(&material);
		const bool blend = (standard && standard->alphaMode == AlphaMode::Blend) ||
			(m_blendSet ? m_blend : scene->skinBlend(bucket));
		auto* pipe = pipelines->get(material, m_mesh->layout(), kSkin, 5, blend, material.depthWrite);
		if (!pipe) continue;
		SDL_BindGPUGraphicsPipeline(pass, pipe);
		if (!bound)
		{
			bindGeometry(pass, *m_mesh);
			SDL_PushGPUVertexUniformData(cmd, 1, palette, sizeof(palette));
			bound = true;
		}
		setColor(frame, material, standard);
		frame[32] = alphaReference(material, standard);
		frame[33] = m_tint[0];
		frame[34] = m_tint[1];
		frame[35] = m_tint[2];
		SDL_PushGPUVertexUniformData(cmd, 0, frame, sizeof(frame));
		SDL_PushGPUFragmentUniformData(cmd, 0, frame, sizeof(frame));
		auto* sampler = (material.sampler ? material.sampler : fallback.sampler)->handle();
		const SDL_GPUTextureSamplerBinding texture{ colorTexture(material, standard, fallback), sampler };
		SDL_BindGPUFragmentSamplers(pass, 0, &texture, 1);
		SDL_DrawGPUIndexedPrimitives(pass, subMesh.count, 1, subMesh.first, 0, 0);
		recordDraw(bucket, subMesh, material, 1);
	}
}
