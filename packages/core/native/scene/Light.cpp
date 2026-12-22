#include "Light.h"
#include "Bvh.h"
#include "Node.h"
#include "Scene.h"
#include <algorithm>
#include <cmath>
#include <cstring>
#include <vector>

static Vector3 axisZ(const Node* n)
{
	if (!n)
		return Vector3(0.f, 0.f, 1.f);
	Matrix w = n->worldMatrix();
	Vector3 dir(w._31, w._32, w._33);
	if (glm_vec3_norm2(dir.v) < 1e-10f) return {0, 0, 1};
	glm_vec3_normalize(dir.v);
	return dir;
}

static Vector3 origin(const Node* n)
{
	if (!n)
		return Vector3(0.f, 0.f, 0.f);
	Matrix w = n->worldMatrix();
	return Vector3(w._41, w._42, w._43);
}

Vector3 DirectionalLight::direction() const
{
	return axisZ(getNode());
}

Vector3 PointLight::position() const
{
	return origin(getNode());
}

Vector3 SpotLight::position() const
{
	return origin(getNode());
}

Vector3 SpotLight::direction() const
{
	return axisZ(getNode());
}

void DirectionalLight::onSceneSet(Scene* scene)
{
	if (auto* cur = getScene(); cur && cur != scene) cur->removeDirectional(this);
	if (scene) scene->addDirectional(this);
}

AABB PointLight::worldBounds() const
{
	return localBounds().transform(Matrix::translate(position()));
}

AABB SpotLight::worldBounds() const
{
	const auto p = position(), d = direction();
	const Vector3 up = std::abs(d.y) > 0.99f ? Vector3{0, 0, 1} : Vector3{0, 1, 0};
	return localBounds().transform(Matrix::lookAt(p, {p.x + d.x, p.y + d.y, p.z + d.z}, up).inverse());
}

void PointLight::setRange(float r)
{
	range = std::max(0.f, r);
	markMoved();
}

AABB PointLight::localBounds() const
{
	float r = range;
	return AABB::from(Vector3(-r, -r, -r), Vector3(r, r, r));
}

void PointLight::onSceneSet(Scene* scene)
{
	if (auto* cur = getScene(); cur && cur != scene)
	{
		cur->removePoint(this);
		if (cur->volumes()) cur->volumes()->remove(this);
	}
	if (!scene) return;
	scene->addPoint(this);
	if (scene->volumes())
		scene->volumes()->insert(this);
}

void SpotLight::setRange(float r)
{
	range = std::max(0.f, r);
	markMoved();
}

void SpotLight::setOuterAngle(float a)
{
	outerAngle = std::clamp(a, 0.001f, 1.569f);
	markMoved();
}

AABB SpotLight::localBounds() const
{
	float len = range;
	if (outerAngle > 1.5707963f)
		return AABB::from(Vector3(-len, -len, -len), Vector3(len, len, len));
	float size = sinf(outerAngle) * len;
	return AABB::from(Vector3(-size, -size, 0.f), Vector3(size, size, len));
}

void SpotLight::onSceneSet(Scene* scene)
{
	if (auto* cur = getScene(); cur && cur != scene)
	{
		cur->removeSpot(this);
		if (cur->volumes()) cur->volumes()->remove(this);
	}
	if (!scene) return;
	scene->addSpot(this);
	if (scene->volumes())
		scene->volumes()->insert(this);
}

// Each directional occupies two float4s. The first also drives the skybox.
void writeGpuLight(const Scene& scene, int layer, float* dst)
{
	const auto& settings = *scene.renderSettings();
	dst[0] = settings.ambientLight.r * settings.ambientIntensity;
	dst[1] = settings.ambientLight.g * settings.ambientIntensity;
	dst[2] = settings.ambientLight.b * settings.ambientIntensity;
	dst[3] = 0;
	dst += 4;
	memset(dst, 0, MaxDirectionalLights * 8 * sizeof(float));
	dst[2] = 1;
	dst[3] = -1;
	// Keep the editor preview light only for scenes with no light components.
	if (scene.Directionals().empty() && scene.Points().empty() && scene.Spots().empty())
	{
		dst[0] = 0.57735027f;
		dst[1] = dst[2] = -dst[0];
		dst[4] = dst[5] = dst[6] = 0.7f;
		return;
	}
	int count = 0;
	for (auto* d : scene.Directionals())
	{
		if (!scene.includes(d->getNode()) || d->illuminance <= 0 || !d->cullingMask) continue;
		if (layer < 0 || d->affects(layer))
		{
			Vector3 dir = d->direction();
			memcpy(dst, dir.v, sizeof(dir.v));
			dst[3] = float(scene.shadows().slot(d));
			dst[4] = d->color.r * d->illuminance;
			dst[5] = d->color.g * d->illuminance;
			dst[6] = d->color.b * d->illuminance;
			dst += 8;
		}
		if (++count == MaxDirectionalLights) break;
	}
}

void writeObjectLights(Scene* scene, const AABB& box, int layer, float* dst)
{
	memset(dst, 0, 64 * sizeof(float));
	if (!scene || !scene->volumes() || !box.valid())
		return;
	std::vector<Drawable*> hit;
	scene->volumes()->queryBox(box, hit);
	Vector3 c = box.center();
	struct Near
	{
		float d;
		PointLight* point;
		SpotLight* spot;
	};
	Near near[4]{};
	int n = 0;
	for (Drawable* d : hit)
	{
		if (!scene->includes(d->getNode())) continue;
		PointLight* point = dynamic_cast<PointLight*>(d);
		SpotLight* spot = point ? nullptr : dynamic_cast<SpotLight*>(d);
		if (point ? !point->affects(layer) || point->intensity <= 0 || point->range <= 0
			: !spot || !spot->affects(layer) || spot->intensity <= 0 || spot->range <= 0)
			continue;
		Vector3 p = point ? point->position() : spot->position();
		float dx = p.x - c.x;
		float dy = p.y - c.y;
		float dz = p.z - c.z;
		float dist = dx * dx + dy * dy + dz * dz;
		int slot = n < 4 ? n : 3;
		if (n < 4)
			++n;
		else
		{
			int far = 0;
			for (int i = 1; i < 4; ++i)
				if (near[i].d > near[far].d)
					far = i;
			if (dist >= near[far].d)
				continue;
			slot = far;
		}
		near[slot] = { dist, point, spot };
	}
	for (int i = 0; i < n; ++i)
	{
		float* o = dst + i * 16;
		const Light* light = near[i].point ? static_cast<Light*>(near[i].point) : near[i].spot;
		o[11] = float(scene->shadows().slot(light));
		o[14] = std::max(0.01f, near[i].point ? near[i].point->radius : near[i].spot->radius);
		o[15] = (near[i].point ? near[i].point->inverseSquaredFalloff : near[i].spot->inverseSquaredFalloff) ? 1.f : 0.f;
		if (near[i].point)
		{
			PointLight* p = near[i].point;
			Vector3 pos = p->position();
			o[0] = pos.x;
			o[1] = pos.y;
			o[2] = pos.z;
			o[3] = p->range;
			o[4] = p->color.r * p->intensity;
			o[5] = p->color.g * p->intensity;
			o[6] = p->color.b * p->intensity;
			o[7] = 1.f;
		}
		else if (near[i].spot)
		{
			SpotLight* s = near[i].spot;
			Vector3 pos = s->position();
			Vector3 dir = s->direction();
			float outer = std::clamp(s->outerAngle, 0.001f, 1.569f);
			float inner = std::clamp(s->innerAngle, 0.f, outer);
			o[0] = pos.x;
			o[1] = pos.y;
			o[2] = pos.z;
			o[3] = s->range;
			o[4] = s->color.r * s->intensity;
			o[5] = s->color.g * s->intensity;
			o[6] = s->color.b * s->intensity;
			o[7] = 2.f;
			o[8] = dir.x;
			o[9] = dir.y;
			o[10] = dir.z;
			o[12] = cosf(inner);
			o[13] = cosf(outer);
		}
	}
}
