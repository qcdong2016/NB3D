#include "Scene.h"
#include "Bvh.h"
#include "Camera.h"
#include "Light.h"
#include "MeshRenderer.h"
#include "Terrain.h"
#include "Texture2D.h"
#include <algorithm>
#include <vector>
#include <cglm/frustum.h>
#include <cglm/box.h>
#include <tracy/Tracy.hpp>

Scene::Scene()
{
		enter(this);
		m_bvh = createComponent<Bvh>();
		m_volumes = createComponent<Bvh>();
}

Scene::~Scene()
{
	leave();
}

void Scene::setFrustum(const Matrix& vp)
{
	glm_frustum_planes((vec4*)vp.v, m_frustum);
}

bool Scene::sees(const AABB& box) const
{
	if (!box.valid())
		return true;
	vec3 b[2];
	glm_vec3_copy((float*)box.v[0], b[0]);
	glm_vec3_copy((float*)box.v[1], b[1]);
	return glm_aabb_frustum(b, (vec4*)m_frustum);
}

void Scene::prepare(const Vector3& eye)
{
	m_eye = eye;
	m_sorted = false;
}

void Scene::noteMoved(Node* n)
{
	if (!m_bvh || !n)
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

void Scene::addDirectional(DirectionalLight* l) { AddLight(m_dir, l); }
void Scene::removeDirectional(DirectionalLight* l) { RemoveLight(m_dir, l); }
void Scene::addPoint(PointLight* l) { AddLight(m_point, l); }
void Scene::removePoint(PointLight* l) { RemoveLight(m_point, l); }
void Scene::addSpot(SpotLight* l) { AddLight(m_spot, l); }
void Scene::removeSpot(SpotLight* l) { RemoveLight(m_spot, l); }
void Scene::addAmbient(AmbientLight* l) { AddLight(m_ambient, l); }
void Scene::removeAmbient(AmbientLight* l) { RemoveLight(m_ambient, l); }
void Scene::addTerrain(Terrain* terrain) { m_terrains.push_back(terrain); }
void Scene::removeTerrain(Terrain* terrain) { std::erase(m_terrains, terrain); }

void Scene::sort()
{
	const int n = (int)m_visible.size();
	const float ex = m_eye.x;
	const float ey = m_eye.y;
	const float ez = m_eye.z;
	std::vector<float> depth((size_t)n);
	std::vector<int> order((size_t)n);
	for (int i = 0; i < n; ++i)
	{
		order[(size_t)i] = i;
		Node* node = m_visible[(size_t)i]->getNode();
		if (!node)
		{
			depth[(size_t)i] = 0.f;
			continue;
		}
		Matrix w = node->worldMatrix();
		float dx = w._41 - ex;
		float dy = w._42 - ey;
		float dz = w._43 - ez;
		depth[(size_t)i] = dx * dx + dy * dy + dz * dz;
	}
	std::stable_sort(order.begin(), order.end(), [&](int a, int b) {
		Drawable* da = m_visible[(size_t)a];
		Drawable* db = m_visible[(size_t)b];
		auto pa = (uint8_t)da->m_pass;
		auto pb = (uint8_t)db->m_pass;
		if (pa != pb)
			return pa < pb;
		if (da->m_order != db->m_order)
			return da->m_order < db->m_order;
		if (da->m_pass == RenderPassKind::Transparent)
			return depth[(size_t)a] > depth[(size_t)b];
		return depth[(size_t)a] < depth[(size_t)b];
	});
	std::vector<Drawable*> next((size_t)n);
	for (int i = 0; i < n; ++i)
		next[(size_t)i] = m_visible[(size_t)order[(size_t)i]];
	m_visible.swap(next);
}

static void ensureDepth(SDL_GPUDevice* device, SharedPtr<Texture2D>& depth, uint32_t w, uint32_t h)
{
	if (!device || !w || !h)
		return;
	if (depth && depth->width() == w && depth->height() == h)
		return;
	SDL_GPUTextureCreateInfo ti{};
	ti.type = SDL_GPU_TEXTURETYPE_2D;
	ti.format = SDL_GPU_TEXTUREFORMAT_D32_FLOAT;
	ti.width = w;
	ti.height = h;
	ti.layer_count_or_depth = 1;
	ti.num_levels = 1;
	ti.usage = SDL_GPU_TEXTUREUSAGE_DEPTH_STENCIL_TARGET;
	depth = Texture2D::create(device, ti);
}

bool Scene::render(SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd, SDL_GPUTexture* target, uint32_t w, uint32_t h, Camera* cam)
{
	if (!device || !cmd || !target || !cam || !w || !h)
		return false;
	ensureDepth(device, m_depth, w, h);
	if (!m_depth)
		return false;
	Matrix vp = cam->viewProj(w, h);
	setFrustum(vp);
	SDL_GPUColorTargetInfo ct{};
	ct.texture = target;
	ct.clear_color = { 0.12f, 0.12f, 0.14f, 1.f };
	ct.load_op = SDL_GPU_LOADOP_CLEAR;
	ct.store_op = SDL_GPU_STOREOP_STORE;
	SDL_GPUDepthStencilTargetInfo dt{};
	dt.texture = m_depth->handle();
	dt.clear_depth = 1.f;
	dt.load_op = SDL_GPU_LOADOP_CLEAR;
	dt.store_op = SDL_GPU_STOREOP_DONT_CARE;
	dt.stencil_load_op = SDL_GPU_LOADOP_DONT_CARE;
	dt.stencil_store_op = SDL_GPU_STOREOP_DONT_CARE;
	writeGpuLight(this, m_gpuLight);
	if (m_volumes) m_volumes->sync();
	prepare(cam->position());
	for (auto* terrain : m_terrains) terrain->prepare(*this, device);
	collectVisible();
	m_instances.prepare(*this, device, cmd, m_visible);
	SDL_GPURenderPass* pass = SDL_BeginGPURenderPass(cmd, &ct, 1, &dt);
	if (!pass) return false;
	{
		ZoneScopedN("Opaque");
		m_instances.draw(cmd, pass, vp, m_visible);
	}
	{
		ZoneScopedN("Transparent");
		draw(cmd, pass, vp, RenderPassKind::Transparent);
	}
	SDL_EndGPURenderPass(pass);
	return true;
}

void Scene::collectVisible()
{
	if (m_sorted) return;
	ZoneScopedN("Cull");
	if (m_bvh)
	{
		m_bvh->sync();
		m_bvh->query(m_frustum, m_visible);
	}
	else
		m_visible.clear();
	for (auto* drawable : m_visible)
		if (auto* renderer = dynamic_cast<MeshRenderer*>(drawable)) renderer->refreshRenderPasses();
	sort();
	m_sorted = true;
}

void Scene::draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& vp, RenderPassKind bucket)
{
	collectVisible();
	for (Drawable* d : m_visible)
	{
		if (d->hasPass(bucket))
			d->draw(cmd, pass, vp, bucket);
	}
}
