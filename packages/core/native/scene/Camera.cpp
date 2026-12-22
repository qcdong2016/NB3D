#include "Camera.h"
#include "Node.h"
#include <cglm/cglm.h>
#include <cmath>

void Camera::orbit(Node* node, const Vector3& at, float yaw, float pitch, float dist)
{
	if (!node)
		return;
	float cp = cosf(pitch);
	Vector3 eye(at.x + cosf(yaw) * cp * dist, at.y + sinf(pitch) * dist, at.z + sinf(yaw) * cp * dist);
	node->lookAt(eye, at);
}

SharedPtr<Ray> Camera::screenPointToRay(const Vector2& point, float width, float height) const
{
	if (width == 0 && height == 0) { width = float(m_w); height = float(m_h); }
	if (!getNode() || !(width > 0 && height > 0)) return {};
	const float half = std::tan(fov * 0.5f);
	const auto world = getNode()->worldMatrix();
	const float x = (2 * point.x - width) * half / height;
	const float y = (2 * point.y - height) * half / height;
	Vector3 dir{x * world._11 + y * world._21 + world._31, x * world._12 + y * world._22 + world._32,
		x * world._13 + y * world._23 + world._33};
	const float length = glm_vec3_norm(dir.v);
	if (!(length > 0) || !std::isfinite(length)) return {};
	auto ray = makeShared<Ray>();
	ray->origin = world.transformPoint({x * nearClip, y * nearClip, nearClip});
	glm_vec3_scale(dir.v, 1.f / length, ray->direction.v);
	return ray;
}

Vector3 Camera::position() const
{
	Node* n = getNode();
	if (!n)
		return Vector3(0.f, 0.f, 0.f);
	Matrix w = n->worldMatrix();
	return Vector3(w._41, w._42, w._43);
}

Matrix Camera::view() const
{
	Node* n = getNode();
	if (!n)
		return Matrix::identity();
	Matrix w = n->worldMatrix();
	return w.inverse();
}

Matrix Camera::proj(float aspect) const
{
	return Matrix::perspective(fov, aspect, nearClip, farClip);
}

void Camera::apply(uint32_t w, uint32_t h)
{
	float aspect = h ? (float)w / (float)h : 1.f;
	m_view = view();
	m_proj = proj(aspect);
	m_vp = m_proj * m_view;
	m_inv = m_vp.inverse();
	m_w = w;
	m_h = h;
	m_ready = w > 0 && h > 0;
}

Matrix Camera::viewProj(uint32_t w, uint32_t h)
{
	apply(w, h);
	return m_vp;
}

bool Camera::unproject(float nx, float ny, float nz, float out[3]) const
{
	if (!m_ready)
		return false;
	vec4 q = { nx, ny, nz, 1.f };
	vec4 p;
	glm_mat4_mulv((vec4*)m_inv.v, q, p);
	if (fabsf(p[3]) < 1e-6f)
		return false;
	out[0] = p[0] / p[3];
	out[1] = p[1] / p[3];
	out[2] = p[2] / p[3];
	return true;
}
