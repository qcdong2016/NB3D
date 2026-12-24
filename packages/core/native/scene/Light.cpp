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
	}
	if (!scene) return;
	scene->addPoint(this);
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
	}
	if (!scene) return;
	scene->addSpot(this);
}
