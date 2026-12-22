#include "SkinnedMeshRenderer.h"
#include "MeshDraw.h"
#include "Node.h"
#include "PipelineCache.h"
#include "Scene.h"
#include <algorithm>
#include <cstring>
#include <tracy/Tracy.hpp>

namespace {
const VertexBind kSkin[] = {
	{ VertexAttr::Position, 0 }, { VertexAttr::Normal, 1 }, { VertexAttr::Uv0, 2 }, { VertexAttr::JointWeight, 3 }, { VertexAttr::JointIndex, 4 },
};
}

AABB SkinnedMeshRenderer::localBounds() const
{
	return m_mesh ? m_mesh->bounds() : AABB();
}

void SkinnedMeshRenderer::onSceneSet(Scene* scene)
{
	if (auto* previous = getScene()) previous->removeSkinnedRenderer(this);
	Drawable::onSceneSet(scene);
	if (scene) scene->addSkinnedRenderer(this);
}

bool SkinnedMeshRenderer::compatibleSkin() const
{
	return m_mesh && m_skeleton && m_skeleton->jointCount() > 0 &&
		m_mesh->jointCount() == m_skeleton->jointCount() && jointCount() == m_skeleton->jointCount() &&
		(m_mesh->skinPath().empty() || m_mesh->skinPath() == m_skeleton->Path());
}

AABB SkinnedMeshRenderer::worldBounds() const
{
	const auto box = localBounds();
	if (!box.valid() || !compatibleSkin()) return Drawable::worldBounds();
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

void SkinnedMeshRenderer::setMesh(Mesh* mesh)
{
	assignMesh(mesh && mesh->skinned() ? mesh : nullptr);
}

std::vector<Node*> SkinnedMeshRenderer::getJoints() const
{
	std::vector<Node*> nodes;
	nodes.reserve(m_joints.size());
	for (const auto& joint : m_joints) nodes.push_back(joint.get());
	return nodes;
}

void SkinnedMeshRenderer::setJoints(Node* const* joints, int count)
{
	m_joints.clear();
	if (!joints || count <= 0)
		return;
	m_joints.reserve(count);
	for (int i = 0; i < count; ++i) m_joints.emplace_back(joints[i]);
}

void SkinnedMeshRenderer::setJoint(int index, Node* node)
{
	if (index < 0)
		return;
	if ((int)m_joints.size() <= index)
		m_joints.resize((size_t)index + 1);
	m_joints[(size_t)index] = node;
}

void SkinnedMeshRenderer::setTint(float r, float g, float b)
{
	m_tint[0] = r;
	m_tint[1] = g;
	m_tint[2] = b;
}

void SkinnedMeshRenderer::draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket)
{
	auto* node = getNode();
	auto* scene = getScene();
	auto* pipelines = scene ? scene->getPipelineCache() : nullptr;
	if (!node || !pipelines || !m_mesh || !m_mesh->vb || !m_mesh->ib) return;
	ZoneScopedN("Skin");
	if (!pipelines->ready()) return;
	const bool shadow = scene->shadows().casting();
	const bool twoSided = shadow && getShadowCastingMode() == ShadowCastingMode::TwoSided;
	const auto& fallback = pipelines->defaultMaterial();
	Matrix palette[Skeleton::maxJoints];
	if (!compatibleSkin()) return;
	for (int i = 0; i < jointCount(); ++i)
	{
		const auto* joint = m_joints[i].get();
		if (!joint) return;
		palette[i] = joint->worldMatrix() * m_skeleton->inverseBind(i);
	}

	MeshDraw::Frame frame{};
	const Matrix world = Matrix::identity();
	MeshDraw::frameBasis(viewProj, world, frame);
	MeshDraw::frameTail(scene, world, worldBounds(), node->layer(), frame);
	bool bound = false;
	for (int slot = 0; slot < m_mesh->subMeshCount(); ++slot)
	{
		const auto& subMesh = m_mesh->subMeshes[slot];
		const auto& material = effectiveMaterial(slot, fallback);
		if (!subMesh.count || material.kind != MaterialKind::Lit || renderPass(&material) != bucket) continue;
		const auto* standard = dynamic_cast<const StandardMaterial*>(&material);
		const bool blend = (standard && standard->alphaMode == AlphaMode::Blend) ||
			(m_blendSet ? m_blend : scene->skinBlend(bucket));
		auto* pipe = pipelines->get(material, m_mesh->layout(), kSkin, 5, blend, material.depthWrite, false, false, shadow || scene->picking(), twoSided);
		if (!pipe) continue;
		SDL_BindGPUGraphicsPipeline(pass, pipe);
		if (!bound)
		{
			MeshDraw::bindGeometry(pass, *m_mesh);
			SDL_PushGPUVertexUniformData(cmd, 1, palette, sizeof(palette));
			bound = true;
		}
		MeshDraw::setColor(frame, material, standard);
		frame[32] = MeshDraw::alphaReference(material, standard);
		frame[33] = m_tint[0];
		frame[34] = m_tint[1];
		frame[35] = m_tint[2];
		MeshDraw::pushFrame(cmd, frame, material, standard, *scene, *this);
		auto* sampler = (material.sampler ? material.sampler : fallback.sampler)->handle();
		SDL_GPUTextureSamplerBinding textures[6]{{ MeshDraw::colorTexture(material, standard, fallback), sampler }};
		MeshDraw::bindTextures(pass, textures, material, standard, fallback, *scene);
		SDL_DrawGPUIndexedPrimitives(pass, subMesh.count, 1, subMesh.first, 0, 0);
		if (!scene->picking()) MeshDraw::recordDraw(bucket, subMesh, material, 1, shadow);
	}
}
