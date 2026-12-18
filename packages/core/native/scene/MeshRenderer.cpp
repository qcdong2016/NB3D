#include "MeshRenderer.h"
#include "Scene.h"
#include "StandardMaterial.h"
#include <algorithm>

void MeshRenderer::assignMesh(Mesh* mesh)
{
	m_mesh = mesh;
	refreshRenderPasses();
	setDrawable(mesh && !mesh->subMeshes.empty());
	if (auto* scene = getScene()) scene->noteMoved(getNode());
}

void MeshRenderer::setMaterial(int slot, Material* material)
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

Material* MeshRenderer::material(int slot) const
{
	return slot >= 0 && size_t(slot) < m_materials.size() ? m_materials[slot].get() : nullptr;
}

void MeshRenderer::clearMaterials()
{
	m_materials.clear();
	refreshRenderPasses();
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
	const auto* assigned = material(slot);
	return assigned ? *assigned : fallback;
}

RenderPassKind MeshRenderer::renderPass(const Material* material) const
{
	const auto* standard = dynamic_cast<const StandardMaterial*>(material);
	if (standard && standard->alphaMode == AlphaMode::Blend) return RenderPassKind::Transparent;
	return material ? material->pass : RenderPassKind::Opaque;
}

void MeshRenderer::refreshRenderPasses()
{
	uint8_t mask = 0;
	for (const auto* mesh : {renderMesh(), transitionMesh()})
		if (mesh)
			for (int slot = 0; slot < mesh->subMeshCount(); ++slot)
				mask |= 1u << uint8_t(renderPass(material(slot)));
	setPassMask(mask);
}
