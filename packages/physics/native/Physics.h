#pragma once

#include "Component.h"
#include "Scene.h"
#include <Jolt/Jolt.h>
#include <Jolt/Physics/Body/BodyID.h>
#include <Jolt/Physics/Collision/Shape/Shape.h>
#include <Jolt/Physics/Body/BodyInterface.h>
#include <memory>
#include "Physics.generated.h"

class PhysicsWorld;

VibeClass({ EditorHidden: true })
class Collider : public Component
{
	GENERATED_BODY()
public:
	VibeProperty({ Range: [0, 10], Step: 0.1 })
	Vector3 center{};
	VibeProperty({ Range: [0.001, 1000], Step: 0.1 })
	Vector3 size{1.f, 1.f, 1.f};
	VibeProperty({})
	bool isTrigger = false;
	VibeProperty({ Range: [0, 1], Step: 0.05 })
	float friction = 0.5f;
	VibeProperty({ Range: [0, 1], Step: 0.05 })
	float restitution = 0.f;

protected:
	friend class PhysicsWorld;
	void onNodeSet(Node* node) override;
	void onSceneSet(Scene* scene) override;
	virtual JPH::RefConst<JPH::Shape> createShape() const;
	PhysicsWorld* m_world{};
};

VibeClass({ Group: "Physics" })
class Rigidbody : public Component
{
	GENERATED_BODY()
public:
	VibeProperty({ Range: [0.001, 10000], Step: 0.1 })
	float mass = 1.f;
	VibeProperty({ Range: [0, 10], Step: 0.1 })
	float linearDamping = 0.05f;
	VibeProperty({ Range: [0, 10], Step: 0.1 })
	float angularDamping = 0.05f;
	VibeProperty({})
	bool useGravity = true;
	VibeProperty({})
	bool isKinematic = false;
	VibeProperty({ Name: "linearVelocity", Type: "Vector3", Get: "getLinearVelocity", Set: "setLinearVelocity" })
	Vector3 getLinearVelocity() const;
	void setLinearVelocity(const Vector3& velocity);
	VibeFunction()
	void teleport(const Vector3& position);
	VibeFunction()
	void addForce(const Vector3& force);
	VibeFunction()
	void addImpulse(const Vector3& impulse);

protected:
	friend class PhysicsWorld;
	void onNodeSet(Node* node) override;
	void onSceneSet(Scene* scene) override;
	JPH::BodyID m_body;
	PhysicsWorld* m_world{};
};

VibeClass({ EditorHidden: true })
class PhysicsWorld : public RefCounted
{
	GENERATED_BODY()
public:
	VibeFunction()
	static SharedPtr<PhysicsWorld> forScene(Node* root);
	VibeFunction()
	static void releaseScene(Node* root);
	explicit PhysicsWorld(Scene* scene);
	~PhysicsWorld() override;
	VibeFunction()
	void step(float deltaTime);
	void registerBody(Rigidbody* body);
	void unregisterBody(Rigidbody* body);
	void rebuild(Collider* collider);
	void registerCollider(Collider* collider);
	void unregisterCollider(Collider* collider);
	JPH::BodyInterface& bodies();
	private:
	struct Impl;
	std::unique_ptr<Impl> m_impl;
	Scene* m_scene;
};
