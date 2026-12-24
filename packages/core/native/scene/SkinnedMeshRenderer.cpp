#include "Renderer.h"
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

void SkinnedMeshRenderer::draw(RenderView& renderView, SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket, const RenderItem& item)
{
	auto* node = getNode();
	auto* pipelines = &PipelineCache::get();
	if (!node || !m_mesh || !m_mesh->vb || !m_mesh->ib) return;
	ZoneScopedN("Skin");
	if (!pipelines->ready()) return;
	const bool shadow = renderView.phase == MeshPass::Shadow;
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
	frame.world = Matrix::identity();
	frame.mvp = viewProj;
	const int slot = item.slot;
	const auto& subMesh = m_mesh->subMeshes[slot];
	const auto& material = effectiveMaterial(slot, fallback);
	if ((renderView.phase == MeshPass::DepthNormal || renderView.phase == MeshPass::Motion) && (!material.depthWrite || !material.depthTest || material.kind == MaterialKind::Water)) return;
	if (!subMesh.count || material.kind != MaterialKind::Lit || renderPass(&material) != bucket) return;
	const auto* standard = dynamic_cast<const StandardMaterial*>(&material);
	const bool blend = bucket == RenderPassKind::Transparent;
	auto* pipe = pipelines->get(material, m_mesh->layout(), kSkin, 5, blend, material.depthWrite, false, false, renderView.phase, twoSided);
	if (!pipe) return;
	SDL_BindGPUGraphicsPipeline(pass, pipe);
	MeshDraw::bindGeometry(pass, *m_mesh);
	SDL_PushGPUVertexUniformData(cmd, 1, palette, sizeof(palette));
	if (renderView.phase == MeshPass::Motion)
	{
		const auto& joints = renderView.motion.at(this).joints;
		Matrix previous[Skeleton::maxJoints];
		for (int i = 0; i < jointCount(); ++i)
			previous[i] = renderView.previousVP * (joints.size() == size_t(jointCount()) ? joints[i] : palette[i]);
		SDL_PushGPUVertexUniformData(cmd, 2, previous, sizeof(previous));
	}
	frame.alphaRef = MeshDraw::alphaReference(material, standard);
	frame.opacity = 1;
	frame.tint = {m_tint[0], m_tint[1], m_tint[2], 1};
	MeshDraw::pushFrame(cmd, frame, material, standard, renderView, *this, bucket);
	auto* sampler = (material.sampler ? material.sampler : fallback.sampler)->handle();
	SDL_GPUTextureSamplerBinding textures[8]{{ MeshDraw::colorTexture(material, standard, fallback), sampler }};
	MeshDraw::bindTextures(pass, textures, material, standard, fallback, renderView);
	SDL_DrawGPUIndexedPrimitives(pass, subMesh.count, 1, subMesh.first, 0, 0);
	if (!renderView.picking()) MeshDraw::recordDraw(bucket, subMesh, material, 1, renderView.phase);
}
