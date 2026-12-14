#pragma once
#include "DebugRenderer.h"
#include "Gizmos.generated.h"

VibeClass()
class Gizmos : public RefCounted
{
	GENERATED_BODY()
public:
	explicit Gizmos(DebugRenderer& renderer) : m_renderer(&renderer) {}

	VibeFunction()
	static SharedPtr<Gizmos> create(DebugRenderer* renderer) { return makeShared<Gizmos>(*renderer); }

	VibeProperty()
	Color color{1.f, 1.f, 1.f};
	VibeProperty()
	Matrix matrix;
	VibeProperty()
	bool depthTest = false;

	VibeFunction()
	void clear() { m_renderer->clear(); }
	VibeFunction()
	void drawLine(const Vector3& from, const Vector3& to);
	VibeFunction()
	void drawTriangle(const Vector3& a, const Vector3& b, const Vector3& c);
	VibeFunction()
	void drawRay(const Vector3& origin, const Vector3& direction);
	VibeFunction()
	void drawWireBounds(const AABB& bounds);
	VibeFunction()
	void drawWireCube(const Vector3& center, const Vector3& size);
	VibeFunction()
	void drawWireSphere(const Vector3& center, float radius);
	VibeFunction()
	void drawWireCircle(const Vector3& center, float radius);
	VibeFunction()
	void drawWireCone(const Vector3& origin, float angle, float range);
	VibeFunction()
	void drawFrustum(const Vector3& center, float fov, float nearClip, float farClip, float aspect);

private:
	template <class Point> void drawLoop(Point point);
	SharedPtr<DebugRenderer> m_renderer;
};
