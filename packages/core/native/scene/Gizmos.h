#pragma once
#include "DebugRenderer.h"
#include "Gizmos.generated.h"

NB3DClass()
class Gizmos : public RefCounted
{
	GENERATED_BODY()
public:
	explicit Gizmos(DebugRenderer& renderer) : m_renderer(&renderer) {}

	NB3DFunction()
	static SharedPtr<Gizmos> create(DebugRenderer* renderer) { return makeShared<Gizmos>(*renderer); }

	NB3DProperty()
	Color color{1.f, 1.f, 1.f};
	NB3DProperty()
	Matrix matrix;
	NB3DProperty()
	bool depthTest = false;

	NB3DFunction()
	void clear() { m_renderer->clear(); }
	NB3DFunction()
	void drawLine(const Vector3& from, const Vector3& to);
	NB3DFunction()
	void drawTriangle(const Vector3& a, const Vector3& b, const Vector3& c);
	NB3DFunction()
	void drawRay(const Vector3& origin, const Vector3& direction);
	NB3DFunction()
	void drawWireBounds(const AABB& bounds);
	NB3DFunction()
	void drawWireCube(const Vector3& center, const Vector3& size);
	NB3DFunction()
	void drawWireSphere(const Vector3& center, float radius);
	NB3DFunction()
	void drawWireCircle(const Vector3& center, float radius);
	NB3DFunction()
	void drawWireCone(const Vector3& origin, float angle, float range);
	NB3DFunction()
	void drawFrustum(const Vector3& center, float fov, float nearClip, float farClip, float aspect);

private:
	template <class Point> void drawLoop(Point point);
	SharedPtr<DebugRenderer> m_renderer;
};
