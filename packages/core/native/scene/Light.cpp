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
	return Vector3(w._31, w._32, w._33);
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
	Scene* cur = getScene();
	if (cur && cur != scene)
		cur->removeDirectional(this);
	if (!scene)
	{
		if (cur)
			cur->removeDirectional(this);
		return;
	}
	scene->addDirectional(this);
}

void PointLight::setRange(float r)
{
	range = r;
	markMoved();
}

AABB PointLight::localBounds() const
{
	float r = range;
	return AABB::from(Vector3(-r, -r, -r), Vector3(r, r, r));
}

void PointLight::onSceneSet(Scene* scene)
{
	Scene* cur = getScene();
	if (cur && cur != scene && cur->volumes())
		cur->volumes()->remove(this);
	if (!scene)
	{
		if (cur)
		{
			cur->removePoint(this);
			if (cur->volumes())
				cur->volumes()->remove(this);
		}
		return;
	}
	scene->addPoint(this);
	if (scene->volumes())
		scene->volumes()->insert(this);
}

void SpotLight::setRange(float r)
{
	range = r;
	markMoved();
}

void SpotLight::setOuterAngle(float a)
{
	outerAngle = a;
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
	Scene* cur = getScene();
	if (cur && cur != scene && cur->volumes())
		cur->volumes()->remove(this);
	if (!scene)
	{
		if (cur)
		{
			cur->removeSpot(this);
			if (cur->volumes())
				cur->volumes()->remove(this);
		}
		return;
	}
	scene->addSpot(this);
	if (scene->volumes())
		scene->volumes()->insert(this);
}

void AmbientLight::onSceneSet(Scene* scene)
{
	Scene* cur = getScene();
	if (cur && cur != scene)
		cur->removeAmbient(this);
	if (!scene)
	{
		if (cur)
			cur->removeAmbient(this);
		return;
	}
	scene->addAmbient(this);
}

void writeGpuLight(const Scene* scene, float* dst)
{
	dst[0] = dst[1] = dst[2] = 0.3f;
	dst[3] = 0.f;
	float dx = 1.f, dy = -1.f, dz = -1.f;
	float len = sqrtf(dx * dx + dy * dy + dz * dz);
	dst[4] = dx / len;
	dst[5] = dy / len;
	dst[6] = dz / len;
	dst[7] = 0.f;
	dst[8] = dst[9] = dst[10] = 0.7f;
	dst[11] = 0.f;
	if (!scene)
		return;
	for (auto* a : scene->Ambients())
	{
		if (!scene->includes(a->getNode())) continue;
		dst[0] = a->color.r * a->brightness;
		dst[1] = a->color.g * a->brightness;
		dst[2] = a->color.b * a->brightness;
		break;
	}
	for (auto* d : scene->Directionals())
	{
		if (!scene->includes(d->getNode())) continue;
		Vector3 dir = d->direction();
		float l = sqrtf(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z);
		if (l > 1e-4f)
		{
			dst[4] = dir.x / l;
			dst[5] = dir.y / l;
			dst[6] = dir.z / l;
		}
		dst[8] = d->color.r * d->illuminance;
		dst[9] = d->color.g * d->illuminance;
		dst[10] = d->color.b * d->illuminance;
		break;
	}
}

void writeObjectLights(Scene* scene, const AABB& box, float* dst)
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
		if (!point && !spot)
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
			float len = sqrtf(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z);
			if (len > 1e-4f)
			{
				dir.x /= len;
				dir.y /= len;
				dir.z /= len;
			}
			float inner = s->innerAngle < s->outerAngle ? s->innerAngle : s->outerAngle;
			float outer = s->outerAngle > s->innerAngle ? s->outerAngle : s->innerAngle;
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
