#include "Scene.h"
#include "Bvh.h"
#include <algorithm>

Scene::Scene()
{
	enter(this);
	m_world.tree = createComponent<Bvh>();
}

Scene::~Scene()
{
	leave();
}

void Scene::noteMoved(Node* n)
{
	if (!m_world.tree || !n)
		return;
	for (const SharedPtr<Component>& c : n->m_components)
	{
		Drawable* d = dynamic_cast<Drawable*>(c.get());
		if (d && d->m_tree)
			d->m_tree->touch(d);
	}
}

template <class T>
static void AddLight(std::vector<T*>& list, T* l)
{
	if (!l || std::find(list.begin(), list.end(), l) != list.end())
		return;
	list.push_back(l);
}

template <class T>
static void RemoveLight(std::vector<T*>& list, T* l)
{
	auto it = std::find(list.begin(), list.end(), l);
	if (it != list.end())
		list.erase(it);
}

void Scene::addDirectional(DirectionalLight* l) { AddLight(m_world.directionals, l); }
void Scene::removeDirectional(DirectionalLight* l) { RemoveLight(m_world.directionals, l); }
void Scene::addPoint(PointLight* l) { AddLight(m_world.points, l); }
void Scene::removePoint(PointLight* l) { RemoveLight(m_world.points, l); }
void Scene::addSpot(SpotLight* l) { AddLight(m_world.spots, l); }
void Scene::removeSpot(SpotLight* l) { RemoveLight(m_world.spots, l); }
void Scene::updateRenderComponents(double seconds)
{
	for (auto* component : m_world.preparation) component->updateRender(seconds);
}

void Scene::addRenderPreparation(Component* component) { m_world.preparation.push_back(component); }
void Scene::removeRenderPreparation(Component* component) { std::erase(m_world.preparation, component); }

void Scene::addSkinnedRenderer(SkinnedMeshRenderer* drawable) { m_world.skinned.push_back(drawable); }
void Scene::removeSkinnedRenderer(SkinnedMeshRenderer* drawable) { std::erase(m_world.skinned, drawable); }
