#pragma once
#include "Physics.h"
#include "SurfaceCollider.generated.h"

// Concave surfaces are static. Bake the full linear transform, including shear
// from rotated children of scaled parents. Translation stays on the Jolt body.
NB3DClass({ EditorHidden: true, Constructible: false })
class SurfaceCollider : public Collider
{
	GENERATED_BODY()
protected:
	using Shape = JPH::RefConst<JPH::Shape>;
	bool getStaticOnly() const override { return true; }
	bool synchronize() override;
	JPH::Quat bodyRotation() const override { return JPH::Quat::sIdentity(); }
	Shape createShape() const override { return m_shape; }
	bool matchesCookedSource(const Matrix& basis) const;
	virtual RefCounted* source() const = 0;
	virtual uint64_t revision() const { return 0; }
	virtual Shape cook(const Matrix& basis, bool reset) = 0;
private:
	WeakPtr<RefCounted> m_source;
	uint64_t m_revision{};
	Matrix m_basis;
	Shape m_shape;
};
