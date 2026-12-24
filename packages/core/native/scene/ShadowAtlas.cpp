#include "Renderer.h"
#include "RenderStats.h"
#include "StaticMeshRenderer.h"
#include <cstring>
#include "ShadowAtlas.h"
#include "Bvh.h"
#include "Camera.h"
#include "LODGroup.h"
#include "Light.h"
#include "Scene.h"
#include <algorithm>
#include <cmath>
#include <cglm/frustum.h>
#include <tracy/Tracy.hpp>

bool ShadowAtlas::Caster::operator==(const Caster& other) const
{
	return node == other.node && vertices == other.vertices && indices == other.indices &&
		first == other.first && count == other.count && twoSided == other.twoSided &&
		!std::memcmp(transform.v, other.transform.v, sizeof(transform.v));
}

bool ShadowAtlas::allocate(SDL_GPUDevice* device, uint32_t size)
{
	if (m_color && m_color->Device() == device && m_color->width() == size) return true;
	SDL_GPUTextureCreateInfo info{};
	info.type = SDL_GPU_TEXTURETYPE_2D;
	info.width = info.height = size;
	info.layer_count_or_depth = info.num_levels = 1;
	info.format = SDL_GPU_TEXTUREFORMAT_R32_FLOAT;
	info.usage = SDL_GPU_TEXTUREUSAGE_COLOR_TARGET | SDL_GPU_TEXTUREUSAGE_SAMPLER;
	auto color = Texture2D::create(device, info);
	info.format = SDL_GPU_TEXTUREFORMAT_D32_FLOAT;
	info.usage = SDL_GPU_TEXTUREUSAGE_DEPTH_STENCIL_TARGET;
	auto depth = Texture2D::create(device, info);
	SDL_GPUSamplerCreateInfo nearest{};
	nearest.address_mode_u = nearest.address_mode_v = SDL_GPU_SAMPLERADDRESSMODE_CLAMP_TO_EDGE;
	auto sampler = GpuSampler::create(device, nearest);
	if (!color || !depth || !sampler) return false;
	m_views.clear();
	m_color = std::move(color);
	m_depth = std::move(depth);
	m_sampler = std::move(sampler);
	return true;
}

namespace {
Matrix lightView(Vector3 origin, Vector3 direction)
{
	const Vector3 up = std::abs(direction.y) > 0.99f ? Vector3{0, 0, 1} : Vector3{0, 1, 0};
	return Matrix::lookAt(origin, {origin.x + direction.x, origin.y + direction.y, origin.z + direction.z}, up);
}

Vector4 bias(const Light& light, float texel)
{
	float strength = std::clamp(light.shadowStrength, 0.f, 1.f);
	return {texel * std::max(0.f, light.shadowBias), texel * std::max(0.f, light.shadowNormalBias),
		strength, light.getShadows() == LightShadows::Soft ? 1.f : 0.f};
}

void cascades(ShadowUniforms& data, const DirectionalLight& sun, const Camera& camera,
	const RenderSettings& settings, int slot, int count, float size)
{
	Matrix view = camera.view();
	const Matrix world = view.inverse();
	const float aspect = float(camera.width()) / camera.height();
	const float slope = std::tan(camera.fov * 0.5f);
	const Matrix rotation = lightView({}, sun.direction());
	float start = camera.nearClip;
	for (int i = 0; i < count; ++i)
	{
		float ratio = 1.f;
		if (i + 1 < count)
		{
			const float split = count == 2 ? settings.shadowCascade2Split : settings.shadowCascade4Split.v[i];
			const float previous = (start - camera.nearClip) / (data.distance.y - camera.nearClip);
			const float upper = 1.f - 0.001f * (count - i - 1);
			ratio = std::clamp(split, std::min(previous + 0.001f, upper), upper);
		}
		const float end = std::lerp(camera.nearClip, data.distance.y, ratio);
		data.splits.v[i] = end;
		// Overlap the previous fade region and fit a rotation-invariant bounding sphere.
		const float begin = i ? std::lerp(start, i > 1 ? data.splits.v[i - 2] : camera.nearClip, data.atlas.w) : start;
		const float half = (end - begin) * 0.5f;
		const float radius = std::sqrt(half * half + end * end * slope * slope * (1 + aspect * aspect)) * size / (size - 8);
		const float texel = 2 * radius / size;
		const Vector3 center = rotation.transformPoint(world.transformPoint({0, 0, begin + half}));
		// Snap in a fixed light basis. Leave room upstream for off-camera casters.
		const float margin = data.distance.y + std::max(0.f, sun.shadowNearPlane);
		Matrix fit = Matrix::identity();
		fit._11 = fit._22 = 1 / radius;
		fit._33 = 1 / (2 * radius + margin);
		fit._41 = -std::round(center.x / texel) * texel / radius;
		fit._42 = -std::round(center.y / texel) * texel / radius;
		fit._43 = (radius + margin - center.z) * fit._33;
		data.projection[slot + i] = fit * rotation;
		data.bias[slot + i] = bias(sun, texel);
		start = end;
	}
}
}

void ShadowAtlas::render(Scene& scene, RenderView& renderView, SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd, Camera& camera)
{
	ZoneScopedN("Shadow atlas");
	m_slots.clear();
	m_uniforms = {};
	const auto& settings = *scene.renderSettings();
	const float far = std::min(camera.farClip, settings.shadowDistance);
	if (far <= camera.nearClip)
	{
		m_color = nullptr;
		m_depth = nullptr;
		m_views.clear();
		return;
	}
	auto enabled = [](const Light* l) { return l->getShadows() != LightShadows::None && l->shadowStrength > 0; };
	int count = int(settings.shadowCascades);
	if (count != 2 && count != 4) count = 1;
	int total = 0, directional = 0;
	for (auto* d : scene.Directionals())
	{
		if (!renderView.includes(d->getNode()) || d->illuminance <= 0 || !d->cullingMask) continue;
		if (enabled(d))
		{
			m_slots[d] = total;
			total += count;
		}
		if (++directional == MaxDirectionalLights) break;
	}
	struct Candidate { const Light* light; float distance; };
	std::vector<Candidate> local;
	auto consider = [&](auto* l) {
		if (!enabled(l) || !l->cullingMask || l->intensity <= 0 || l->range <= std::max(0.001f, l->shadowNearPlane) ||
			!renderView.includes(l->getNode()) || !renderView.sees(l->worldBounds())) return;
		auto p = l->position(), eye = renderView.eye;
		if (camera.view().transformPoint(p).z < far + l->range)
			local.push_back({l, glm_vec3_distance(p.v, eye.v) / l->range});
	};
	for (auto* l : scene.Spots()) consider(l);
	for (auto* l : scene.Points()) consider(l);
	std::stable_sort(local.begin(), local.end(), [](auto a, auto b) { return a.distance < b.distance; });
	for (auto item : local)
	{
		const int faces = dynamic_cast<const SpotLight*>(item.light) ? 1 : 6;
		if (total + faces > ShadowUniforms::MaxViews) continue;
		m_slots[item.light] = total;
		total += faces;
	}
	if (!total)
	{
		m_color = nullptr;
		m_depth = nullptr;
		m_views.clear();
		return;
	}
	const int grid = total == 1 ? 1 : total <= 4 ? 2 : 4;
	const int resolution = 1024 << std::clamp(int(settings.shadowResolution), 0, 2);
	const int tile = resolution / grid;
	if (!allocate(device, resolution))
	{
		m_slots.clear();
		return;
	}
	m_uniforms.atlas = {float(grid), 1.f / resolution, float(count), std::clamp(settings.shadowCascadeBlend, 0.f, 0.4f)};
	m_uniforms.distance = {camera.nearClip, far, 0, 0};
	Matrix cameraView = camera.view();
	m_uniforms.viewDepth = {cameraView._13, cameraView._23, cameraView._33, cameraView._43};
	const Light* owners[ShadowUniforms::MaxViews]{};
	const Vector3 faces[] = {{1,0,0}, {-1,0,0}, {0,1,0}, {0,-1,0}, {0,0,1}, {0,0,-1}};
	for (auto [light, slot] : m_slots)
	{
		if (auto* sun = dynamic_cast<const DirectionalLight*>(light))
		{
			cascades(m_uniforms, *sun, camera, settings, slot, count, float(tile));
			std::fill_n(owners + slot, count, sun);
			continue;
		}
		auto* spot = dynamic_cast<const SpotLight*>(light);
		auto* point = dynamic_cast<const PointLight*>(light);
		const float range = spot ? spot->range : point->range;
		const float angle = spot ? std::clamp(spot->outerAngle, 0.001f, 1.569f) : 0.78539816f;
		const auto origin = spot ? spot->position() : point->position();
		const float tangent = std::tan(angle) * tile / (tile - 8);
		const auto proj = Matrix::perspective(2 * std::atan(tangent), 1, std::max(0.001f, light->shadowNearPlane), range);
		for (int i = 0; i < (spot ? 1 : 6); ++i)
		{
			owners[slot + i] = light;
			auto dir = spot ? spot->direction() : faces[i];
			m_uniforms.projection[slot + i] = proj * lightView(origin, dir);
			m_uniforms.bias[slot + i] = bias(*light, 2 * tangent / tile);
		}
	}

	if (m_views.size() != size_t(total)) m_views.clear();
	m_views.resize(total);
	int dirty = 0;
	m_casting = true;
	for (int i = 0; i < total; ++i)
	{
		auto& view = m_views[i];
		vec4 planes[6];
		glm_frustum_planes(m_uniforms.projection[i].v, planes);
		scene.tree()->query(planes, view.casters);
		std::erase_if(view.casters, [&](Drawable* d) {
			auto* mesh = dynamic_cast<MeshRenderer*>(d);
			if (!mesh || mesh->getShadowCastingMode() == ShadowCastingMode::Off || !renderView.includes(d->getNode())) return true;
			if (!owners[i]->affects(d->getNode()->layer())) return true;
			if (auto* group = dynamic_cast<LODGroup*>(mesh))
				if (!group->selectLOD(renderView.eye, 0.5f * std::clamp(settings.shadowLODBias, 0.1f, 2.f) / std::tan(camera.fov * 0.5f), &camera, true)) return true;
			return false;
		});
		view.list.build(view.casters, m_uniforms.projection[i], true);
		// Cache only geometry whose coverage is independent of time, textures and skinning.
		view.next.clear();
		bool reusable = true;
		for (const auto& item : view.list.opaque)
		{
			auto* mesh = dynamic_cast<StaticMeshRenderer*>(item.drawable);
			const auto* material = item.material;
			const auto* standard = dynamic_cast<const StandardMaterial*>(material);
			if (!mesh || mesh->lodCoverage() < 1 || (material && (material->wireframe ||
				material->kind != MaterialKind::Lit || !standard || standard->alphaMode != AlphaMode::Opaque ||
				(standard->shader && standard->shader->deforms))))
			{
				reusable = false;
				break;
			}
			auto* node = mesh->getNode();
			const auto& part = item.mesh->subMeshes[item.slot];
			view.next.push_back({node->id(), item.mesh->vb.get(), item.mesh->ib.get(), part.first, part.count,
				(material && material->doubleSided) || mesh->getShadowCastingMode() == ShadowCastingMode::TwoSided,
				node->worldMatrix()});
		}
		view.dirty = !reusable || !view.valid || view.next != view.snapshot ||
			std::memcmp(view.projection.v, m_uniforms.projection[i].v, sizeof(Matrix)) != 0;
		view.valid = reusable;
		view.snapshot.swap(view.next);
		view.projection = m_uniforms.projection[i];
		if (view.dirty)
		{
			++dirty;
			view.batches.prepare(renderView, device, cmd, view.list.opaque);
		}
		else ++RenderStats::recording.cachedShadowViews;
	}
	if (!dirty)
	{
		m_casting = false;
		return;
	}
	auto* clear = dirty < total ? PipelineCache::get().fullscreen(MaterialKind::ShadowClear,
		SDL_GPU_TEXTUREFORMAT_R32_FLOAT, SDL_GPU_COMPAREOP_ALWAYS) : nullptr;
	if (dirty < total && !clear)
	{
		m_views.clear();
		m_slots.clear();
		m_uniforms = {};
		m_casting = false;
		return;
	}
	SDL_GPUColorTargetInfo color{};
	color.texture = m_color->handle();
	color.clear_color = {1, 1, 1, 1};
	color.load_op = clear ? SDL_GPU_LOADOP_LOAD : SDL_GPU_LOADOP_CLEAR;
	color.store_op = SDL_GPU_STOREOP_STORE;
	SDL_GPUDepthStencilTargetInfo depth{};
	depth.texture = m_depth->handle();
	depth.clear_depth = 1;
	depth.load_op = SDL_GPU_LOADOP_CLEAR;
	depth.store_op = SDL_GPU_STOREOP_DONT_CARE;
	auto* pass = SDL_BeginGPURenderPass(cmd, &color, 1, &depth);
	if (pass)
	{
		for (int i = 0; i < total; ++i)
		{
			if (!m_views[i].dirty) continue;
			SDL_Rect rect{i % grid * tile, i / grid * tile, tile, tile};
			SDL_GPUViewport viewport{float(rect.x), float(rect.y), float(tile), float(tile), 0, 1};
			SDL_SetGPUViewport(pass, &viewport);
			SDL_SetGPUScissor(pass, &rect);
			auto& view = m_views[i];
			if (clear)
			{
				SDL_BindGPUGraphicsPipeline(pass, clear);
				SDL_DrawGPUPrimitives(pass, 3, 1, 0, 0);
			}
			++RenderStats::recording.shadowViews;
			view.batches.draw(renderView, cmd, pass, m_uniforms.projection[i], view.list.opaque);
		}
		SDL_EndGPURenderPass(pass);
	}
	else
	{
		m_views.clear();
		m_uniforms = {};
		m_slots.clear();
	}
	m_casting = false;
}
