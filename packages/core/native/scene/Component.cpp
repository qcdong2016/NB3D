#include "Renderer.h"
#include "Component.h"
#include "Bvh.h"
#include "Node.h"
#include "Scene.h"

Component::~Component() = default;

int Component::nodeIndex() const
{
	for (int index = 0; m_node && index < m_node->componentCount(); ++index)
		if (m_node->component(index) == this) return index;
	return -1;
}

void Component::propertyChanged(const char* field)
{
	auto* scene = getScene();
	auto* observer = scene ? scene->observer : nullptr;
	if (observer && observer->target == m_node->id())
		observer->pending.push_back({m_node->id(), "property", nodeIndex(), field});
}

Scene* Component::getScene() const
{
	return m_node ? m_node->getScene() : nullptr;
}

void Component::remove()
{
	if (m_node)
		m_node->removeComponent(this);
}

void Component::onNodeSet(Node*)
{
}

void Component::onSceneSet(Scene*)
{
}

void Component::setNode(Node* node)
{
	if (m_node == node)
		return;
	Scene* prev = m_node ? m_node->getScene() : nullptr;
	if (prev)
		onSceneSet(nullptr);
	m_node = node;
	onNodeSet(node);
	Scene* cur = m_node ? m_node->getScene() : nullptr;
	if (cur)
		onSceneSet(cur);
}

void Drawable::draw(RenderView& renderView, SDL_GPUCommandBuffer*, SDL_GPURenderPass*, const Matrix&, RenderPassKind, const RenderItem& item)
{
}

void Drawable::markMoved()
{
	if (m_tree)
		m_tree->touch(this);
}

AABB Drawable::worldBounds() const
{
	Node* n = getNode();
	AABB local = localBounds();
	if (!local.valid() || !n)
	{
		AABB box;
		box.v[0][0] = box.v[0][1] = box.v[0][2] = -1e8f;
		box.v[1][0] = box.v[1][1] = box.v[1][2] = 1e8f;
		return box;
	}
	return local.transform(n->worldMatrix());
}

void Drawable::setDrawable(bool on)
{
	if (m_drawable == on)
		return;
	m_drawable = on;
	Scene* scene = getScene();
	if (!scene || !scene->tree())
		return;
	if (on)
		scene->tree()->insert(this);
	else
		scene->tree()->remove(this);
}

void Drawable::onSceneSet(Scene* scene)
{
	Scene* cur = getScene();
	if (m_leaf >= 0 && cur && cur->tree())
		cur->tree()->remove(this);
	if (scene && scene->tree() && m_drawable)
		scene->tree()->insert(this);
}
