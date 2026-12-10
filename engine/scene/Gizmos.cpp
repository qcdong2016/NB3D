#include "Gizmos.h"
#include <array>
#include <cmath>

void Gizmos::drawLine(const Vector3& from, const Vector3& to)
{
	m_renderer->addLine(matrix.transformPoint(from), matrix.transformPoint(to), color, depthTest);
}

void Gizmos::drawTriangle(const Vector3& a, const Vector3& b, const Vector3& c)
{
	m_renderer->addTriangle(matrix.transformPoint(a), matrix.transformPoint(b), matrix.transformPoint(c), color, depthTest);
}

void Gizmos::drawRay(const Vector3& origin, const Vector3& direction)
{
	drawLine(origin, Vector3(origin.x + direction.x, origin.y + direction.y, origin.z + direction.z));
}

void Gizmos::drawWireBounds(const AABB& bounds)
{
	if (!bounds.valid()) return;
	const auto min = bounds.min(), max = bounds.max();
	Vector3 corners[8];
	for (int i = 0; i < 8; ++i)
		corners[i] = {i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z};
	for (int axis : {1, 2, 4})
		for (int i = 0; i < 8; ++i)
			if (!(i & axis)) drawLine(corners[i], corners[i | axis]);
}

void Gizmos::drawWireCube(const Vector3& center, const Vector3& size)
{
	const Vector3 half(std::abs(size.x) * 0.5f, std::abs(size.y) * 0.5f, std::abs(size.z) * 0.5f);
	drawWireBounds(AABB::from({center.x - half.x, center.y - half.y, center.z - half.z},
		{center.x + half.x, center.y + half.y, center.z + half.z}));
}

template <class Point> void Gizmos::drawLoop(Point point)
{
	constexpr int segments = 32;
	constexpr float turn = 6.28318530718f;
	const Vector3 start = point(1.f, 0.f);
	Vector3 previous = start;
	for (int i = 1; i < segments; ++i)
	{
		const float angle = turn * float(i) / segments;
		const Vector3 next = point(std::cos(angle), std::sin(angle));
		drawLine(previous, next);
		previous = next;
	}
	drawLine(previous, start);
}

void Gizmos::drawWireSphere(const Vector3& c, float radius)
{
	if (!std::isfinite(radius) || radius <= 0.f) return;
	drawLoop([&](float x, float y) { return Vector3(c.x + x * radius, c.y + y * radius, c.z); });
	drawLoop([&](float x, float y) { return Vector3(c.x, c.y + x * radius, c.z + y * radius); });
	drawWireCircle(c, radius);
}

void Gizmos::drawWireCircle(const Vector3& center, float radius)
{
	if (!std::isfinite(radius) || radius <= 0.f) return;
	drawLoop([&](float x, float z) { return Vector3(center.x + x * radius, center.y, center.z + z * radius); });
}

void Gizmos::drawWireCone(const Vector3& origin, float angle, float range)
{
	if (!(angle > 0.f && angle < 3.14159265f && range > 0.f && std::isfinite(range))) return;
	const float radius = std::sin(angle) * range;
	const float z = origin.z + std::cos(angle) * range;
	const auto rim = [&](float x, float y) { return Vector3(origin.x + x * radius, origin.y + y * radius, z); };
	drawLoop(rim);
	drawLine(origin, rim(1, 0));
	drawLine(origin, rim(-1, 0));
	drawLine(origin, rim(0, 1));
	drawLine(origin, rim(0, -1));
}

void Gizmos::drawFrustum(const Vector3& center, float fov, float nearClip, float farClip, float aspect)
{
	if (!(fov > 0.f && fov < 3.14159265f && nearClip > 0.f && farClip > nearClip &&
		std::isfinite(farClip) && aspect > 0.f && std::isfinite(aspect))) return;
	const auto face = [&](float depth) {
		const float h = depth * std::tan(fov * 0.5f), w = h * aspect, z = center.z + depth;
		return std::array<Vector3, 4>{
			Vector3(center.x - w, center.y - h, z), Vector3(center.x + w, center.y - h, z),
			Vector3(center.x + w, center.y + h, z), Vector3(center.x - w, center.y + h, z),
		};
	};
	const auto front = face(nearClip), back = face(farClip);
	for (size_t i = 0; i < front.size(); ++i)
	{
		const auto next = (i + 1) % front.size();
		drawLine(front[i], front[next]);
		drawLine(back[i], back[next]);
		drawLine(front[i], back[i]);
	}
}
