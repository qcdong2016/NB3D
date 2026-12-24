#include "Profiler.h"
#include "Scene.h"
#include "PostProcess.h"
#include "Bvh.h"
#include "Camera.h"
#include "Light.h"
#include "LODGroup.h"
#include <cmath>
#include "SkinnedMeshRenderer.h"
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
void Scene::updateRenderComponents(double seconds)
{
	for (auto* component : m_renderPreparation) component->updateRender(seconds);
}

void Scene::addRenderPreparation(Component* component) { m_renderPreparation.push_back(component); }
void Scene::removeRenderPreparation(Component* component) { std::erase(m_renderPreparation, component); }

void Scene::addSkinnedRenderer(SkinnedMeshRenderer* drawable) { m_skinned.push_back(drawable); }
void Scene::removeSkinnedRenderer(SkinnedMeshRenderer* drawable) { std::erase(m_skinned, drawable); }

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

bool Scene::render(SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd, SDL_GPUTexture* color,
	SDL_GPUTexture* depth, uint32_t w, uint32_t h, Camera* cam, PostProcess& post)
{
	if (!device || !cmd || !color || !depth || !cam || !w || !h)
		return false;
	Matrix vp = cam->viewProj(w, h);
	setFrustum(vp);
	m_cullingMask = static_cast<uint32_t>(cam->cullingMask);
	SDL_GPUColorTargetInfo ct{};
	ct.texture = color;
	ct.clear_color = {cam->backgroundColor.r, cam->backgroundColor.g, cam->backgroundColor.b, 1.f};
	ct.load_op = SDL_GPU_LOADOP_CLEAR;
	ct.store_op = SDL_GPU_STOREOP_STORE;
	SDL_GPUDepthStencilTargetInfo dt{};
	dt.texture = depth;
	dt.clear_depth = 1.f;
	dt.load_op = SDL_GPU_LOADOP_CLEAR;
	dt.store_op = post.getHasOcclusion() ? SDL_GPU_STOREOP_STORE : SDL_GPU_STOREOP_DONT_CARE;
	dt.stencil_load_op = SDL_GPU_LOADOP_DONT_CARE;
	dt.stencil_store_op = SDL_GPU_STOREOP_DONT_CARE;
	if (m_volumes) m_volumes->sync();
	prepare(cam->position());
	m_fog = {};
	const auto& settings = *m_settings;
	const auto* sky = cam->getNode() ? cam->getNode()->getComponent<Skybox>() : nullptr;
	if (!sky && settings.skyboxEnabled) sky = settings.getSkybox();
	if (sky) m_environment = { sky->zenith, sky->horizon, sky->ground };
	else m_environment.fill(settings.ambientLight);
	if (settings.fog)
	{
		const auto& c = settings.fogColor;
		m_fog.colorDensity = {c.r, c.g, c.b, std::max(0.f, settings.fogDensity)};
		m_fog.eyeStart = {m_eye, std::max(0.f, settings.fogStartDistance)};
		m_fog.modeEndHeightFar = {float(settings.fogMode), settings.fogEndDistance,
			std::max(0.f, settings.skyFogHeight), cam->farClip};
	}
	for (auto* component : m_renderPreparation) component->prepareRender(*this, device);
	for (auto* skin : m_skinned) skin->markMoved();
	m_bvh->sync();
	m_shadows.render(*this, device, cmd, *cam);
	m_lightLayers = 0;
	collectVisible(cam);
	NB3D_PROFILE_COUNTER(visible, m_visible.size());
	if (!m_renderPreparation.empty())
	{
		const Matrix view = cam->view();
		for (auto* component : m_renderPreparation) component->prepareView(*this, cmd, view);
	}
	m_instances.prepare(*this, device, cmd, m_visible);
	SDL_GPURenderPass* pass = SDL_BeginGPURenderPass(cmd, &ct, 1, &dt);
	if (!pass) return false;
	{
		ZoneScopedN("Opaque");
		m_instances.draw(cmd, pass, vp, m_visible);
		NB3D_PROFILE_COUNTER(batches, m_instances.stats().batches);
		NB3D_PROFILE_COUNTER(meshInstances, m_instances.stats().instances);
		NB3D_PROFILE_COUNTER(instanceDrawsSaved, m_instances.stats().unbatchedDraws - m_instances.stats().draws);
	}
	// Only shade pixels still at the clear depth, before blending transparent surfaces.
	if (sky && cam->getClearFlags() == CameraClearFlags::Skybox)
		sky->draw(cmd, pass, *cam, *this);
	if (post.getHasOcclusion())
	{
		ZoneScopedN("SSAO");
		SDL_EndGPURenderPass(pass);
		if (!post.occlude(*m_pipeline, cmd, color, depth, *cam, settings)) return false;
		ct.load_op = dt.load_op = SDL_GPU_LOADOP_LOAD;
		dt.store_op = SDL_GPU_STOREOP_DONT_CARE;
		pass = SDL_BeginGPURenderPass(cmd, &ct, 1, &dt);
		if (!pass) return false;
	}
	{
		ZoneScopedN("Transparent");
		draw(cmd, pass, vp, RenderPassKind::Transparent);
	}
	SDL_EndGPURenderPass(pass);
	return true;
}

const float* Scene::gpuLight(int layer) const
{
	const int index = layer + 1;
	const uint64_t bit = 1ull << index;
	if (!(m_lightLayers & bit))
	{
		writeGpuLight(*this, layer, m_gpuLight[index]);
		m_lightLayers |= bit;
	}
	return m_gpuLight[index];
}

void Scene::collectVisible(Camera* camera)
{
	if (m_sorted) return;
	ZoneScopedN("Cull");
	if (m_bvh)
	{
		if (!camera)
		{
			for (auto* skin : m_skinned) skin->markMoved();
			m_bvh->sync();
		}
		m_bvh->query(m_frustum, m_visible);
	}
	else
		m_visible.clear();
	// Cull before sorting and building instance batches, for both render passes.
	const float projectionScale = camera ? 0.5f / std::tan(camera->fov * 0.5f) : 1.f;
	if (camera) camera->m_lodCounts.fill(0);
	std::erase_if(m_visible, [&](Drawable* drawable) {
		if (!includes(drawable->getNode())) return true;
		auto* renderer = dynamic_cast<MeshRenderer*>(drawable);
		if (renderer && renderer->getShadowCastingMode() == ShadowCastingMode::ShadowsOnly) return true;
		auto* group = dynamic_cast<LODGroup*>(drawable);
		if (!group) return false;
		if (!group->selectLOD(m_eye, projectionScale, camera)) return true;
		if (camera) ++camera->m_lodCounts[group->currentLOD()];
		return false;
	});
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
