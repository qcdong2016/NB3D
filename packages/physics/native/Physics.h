#pragma once

#include "Component.h"
#include "Scene.h"
#include <Jolt/Jolt.h>
#include <Jolt/Physics/Body/BodyID.h>
#include <Jolt/Physics/Collision/Shape/Shape.h>
#include <Jolt/Physics/Body/BodyInterface.h>
#include <Jolt/Physics/Character/CharacterVirtual.h>
#include <memory>
#include "Physics.generated.h"

class PhysicsWorld;

VibeEnum()
enum class PhysicsEventType : uint8_t { CollisionEnter, CollisionExit, TriggerEnter, TriggerExit };

VibeClass({ EditorHidden: true })
class Collider : public Component
{
	GENERATED_BODY()
public:
	VibeProperty({ Range: [0, 10], Step: 0.1 })
	Vector3 center{};
	VibeProperty({ Range: [0.001, 1000], Step: 0.1 })
	Vector3 size{1.f, 1.f, 1.f};
	VibeProperty({ Name: "isTrigger", Type: "bool", Get: "isTrigger", Set: "setTrigger" });
	bool isTrigger() const { return m_isTrigger; }
	void setTrigger(bool value);
	VibeProperty({ Name: "collisionLayer", Type: "int", Get: "collisionLayer", Set: "setCollisionLayer", Range: [0, 15], Step: 1 });
	int collisionLayer() const { return m_collisionLayer; }
	void setCollisionLayer(int value);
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
	bool m_isTrigger{};
	int m_collisionLayer{};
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

VibeClass({ Group: "Physics" })
class CharacterController : public Component
{
	GENERATED_BODY()
public:
	VibeProperty({ Range: [0.05, 5], Step: 0.05 })
	float radius = 0.4f;
	VibeProperty({ Range: [0.2, 5], Step: 0.05 })
	float height = 1.8f;
	VibeProperty({ Range: [0, 89], Step: 1 })
	float maxSlopeAngle = 50.f;
	VibeProperty({})
	Vector3 upDirection{0.f, 1.f, 0.f};
	VibeProperty({ Range: [0, 2], Step: 0.05 })
	float stepOffset = 0.3f;
	VibeProperty({ Range: [0, 1], Step: 0.01 })
	float floorSnapLength = 0.1f;
	VibeProperty({ Range: [0, 0.2], Step: 0.001 })
	float safeMargin = 0.02f;
	VibeProperty({ Range: [0, 5], Step: 0.1 })
	float gravityScale = 1.f;
	VibeProperty({ Range: [1, 10], Step: 1 })
	int maxSlideIterations = 6;
	VibeProperty({})
	bool floorStopOnSlope = true;
	VibeProperty({ Name: "collisionLayer", Type: "int", Get: "collisionLayer", Set: "setCollisionLayer", Range: [0, 15], Step: 1 });
	int collisionLayer() const { return m_collisionLayer; }
	void setCollisionLayer(int value);
	VibeProperty({ Name: "isGrounded", Type: "bool", Get: "isGrounded", EditAnywhere: false });
	bool isGrounded() const;
	VibeProperty({ Name: "isOnWall", Type: "bool", Get: "isOnWall", EditAnywhere: false });
	bool isOnWall() const;
	VibeProperty({ Name: "isOnCeiling", Type: "bool", Get: "isOnCeiling", EditAnywhere: false });
	bool isOnCeiling() const;
	VibeProperty({ Name: "velocity", Type: "Vector3", Get: "velocity", Set: "setVelocity", EditAnywhere: false });
	Vector3 velocity() const;
	void setVelocity(const Vector3& value);
	VibeFunction()
	void move(const Vector3& displacement);
	VibeFunction()
	void jump(float speed = 6.f);
	VibeFunction()
	void teleport(const Vector3& position);
protected:
	friend class PhysicsWorld;
	void onSceneSet(Scene* scene) override;
	std::unique_ptr<JPH::CharacterVirtual> m_character;
	Vector3 m_pendingDisplacement{};
	bool m_hasMoveRequest{};
	PhysicsWorld* m_world{};
	int m_collisionLayer{};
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
	VibeFunction()
	void stepFixed();
	VibeFunction()
	static void setLayerCollision(int layerA, int layerB, bool enabled);
	VibeFunction()
	std::vector<double> drainEvents();
	void registerBody(Rigidbody* body);
	void unregisterBody(Rigidbody* body);
	void rebuild(Collider* collider);
	void registerCollider(Collider* collider);
	void unregisterCollider(Collider* collider);
	void registerCharacter(CharacterController* controller);
	void unregisterCharacter(CharacterController* controller);
	JPH::BodyInterface& bodies();
	private:
	struct Impl;
	std::unique_ptr<Impl> m_impl;
	Scene* m_scene;
};
