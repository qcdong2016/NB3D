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

NB3DEnum()
enum class PhysicsEventType : uint8_t { CollisionEnter, CollisionExit, TriggerEnter, TriggerExit };

NB3DClass({ EditorHidden: true, Constructible: false })
class Collider : public Component
{
	GENERATED_BODY()
public:
	NB3DProperty({ Range: [0, 10], Step: 0.1 })
	Vector3 center{};
	NB3DProperty({ Name: "isTrigger", Type: "bool", Get: "isTrigger", Set: "setTrigger" });
	bool isTrigger() const { return m_isTrigger; }
	void setTrigger(bool value);
	NB3DProperty({ Name: "collisionLayer", Type: "int", Get: "collisionLayer", Set: "setCollisionLayer", Range: [0, 15], Step: 1 });
	int collisionLayer() const { return m_collisionLayer; }
	void setCollisionLayer(int value);
	NB3DProperty({ Range: [0, 1], Step: 0.05 })
	float friction = 0.5f;
	NB3DProperty({ Range: [0, 1], Step: 0.05 })
	float restitution = 0.f;

protected:
	friend class PhysicsWorld;
	friend class Rigidbody;
	friend class TerrainCollider;
	void onNodeSet(Node* node) override;
	void onSceneSet(Scene* scene) override;
	virtual JPH::RefConst<JPH::Shape> createShape() const = 0;
	virtual bool getStaticOnly() const { return false; }
	virtual bool synchronize() { return false; }
	virtual JPH::Quat bodyRotation() const;
	PhysicsWorld* m_world{};
	bool m_isTrigger{};
	int m_collisionLayer{};
};

NB3DClass({ Group: "Physics" })
class Rigidbody : public Component
{
	GENERATED_BODY()
public:
	NB3DProperty({ Range: [0.001, 10000], Step: 0.1 })
	float mass = 1.f;
	NB3DProperty({ Range: [0, 10], Step: 0.1 })
	float linearDamping = 0.05f;
	NB3DProperty({ Range: [0, 10], Step: 0.1 })
	float angularDamping = 0.05f;
	NB3DProperty({})
	bool useGravity = true;
	NB3DProperty({})
	bool isKinematic = false;
	NB3DProperty({ Name: "linearVelocity", Type: "Vector3", Get: "getLinearVelocity", Set: "setLinearVelocity" })
	Vector3 getLinearVelocity() const;
	void setLinearVelocity(const Vector3& velocity);
	NB3DFunction()
	void teleport(const Vector3& position);
	NB3DFunction()
	void addForce(const Vector3& force);
	NB3DFunction()
	void addImpulse(const Vector3& impulse);

protected:
	friend class PhysicsWorld;
	void onNodeSet(Node* node) override;
	void onSceneSet(Scene* scene) override;
	JPH::BodyID m_body;
	PhysicsWorld* m_world{};
};

NB3DClass({ Group: "Physics" })
class CharacterController : public Component
{
	GENERATED_BODY()
public:
	NB3DProperty({ Range: [0.05, 5], Step: 0.05 })
	float radius = 0.4f;
	NB3DProperty({ Range: [0.2, 5], Step: 0.05 })
	float height = 1.8f;
	NB3DProperty({ Range: [0, 89], Step: 1 })
	float maxSlopeAngle = 50.f;
	NB3DProperty({})
	Vector3 upDirection{0.f, 1.f, 0.f};
	NB3DProperty({ Range: [0, 2], Step: 0.05 })
	float stepOffset = 0.3f;
	NB3DProperty({ Range: [0, 1], Step: 0.01 })
	float floorSnapLength = 0.1f;
	NB3DProperty({ Range: [0, 0.2], Step: 0.001 })
	float safeMargin = 0.02f;
	NB3DProperty({ Range: [0, 5], Step: 0.1 })
	float gravityScale = 1.f;
	NB3DProperty({ Range: [1, 10], Step: 1 })
	int maxSlideIterations = 6;
	NB3DProperty({})
	bool floorStopOnSlope = true;
	NB3DProperty({ Name: "collisionLayer", Type: "int", Get: "collisionLayer", Set: "setCollisionLayer", Range: [0, 15], Step: 1 });
	int collisionLayer() const { return m_collisionLayer; }
	void setCollisionLayer(int value);
	NB3DProperty({ Name: "isGrounded", Type: "bool", Get: "isGrounded", EditAnywhere: false });
	bool isGrounded() const;
	NB3DProperty({ Name: "isOnWall", Type: "bool", Get: "isOnWall", EditAnywhere: false });
	bool isOnWall() const;
	NB3DProperty({ Name: "isOnCeiling", Type: "bool", Get: "isOnCeiling", EditAnywhere: false });
	bool isOnCeiling() const;
	NB3DProperty({ Name: "velocity", Type: "Vector3", Get: "velocity", Set: "setVelocity", EditAnywhere: false });
	Vector3 velocity() const;
	void setVelocity(const Vector3& value);
	NB3DFunction()
	void move(const Vector3& displacement);
	NB3DFunction()
	void jump(float speed = 6.f);
	NB3DFunction()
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

NB3DClass({ Constructible: false, EditorHidden: true })
class RaycastHit : public RefCounted
{
	GENERATED_BODY()
public:
	NB3DProperty({ Name: "node", Type: "Node*", Get: "getNode", EditAnywhere: false });
	Node* getNode() const { return m_node.get(); }
	NB3DProperty({ Name: "collider", Type: "Collider*", Get: "getCollider", EditAnywhere: false });
	Collider* getCollider() const { return m_collider.get(); }
	NB3DProperty()
	Vector3 point{};
	NB3DProperty()
	Vector3 normal{};
	NB3DProperty()
	float distance{};
private:
	friend class PhysicsWorld;
	SharedPtr<Node> m_node;
	SharedPtr<Collider> m_collider;
};

NB3DClass({ EditorHidden: true })
class Physics
{
	GENERATED_BODY()
public:
	NB3DFunction()
	static SharedPtr<RaycastHit> raycast(const Vector3& origin, const Vector3& direction, float maxDistance = 1000000.f, int layerMask = -1, bool includeTriggers = false);
};

NB3DClass({ EditorHidden: true })
class PhysicsWorld : public RefCounted
{
	GENERATED_BODY()
public:
	NB3DFunction()
	static SharedPtr<PhysicsWorld> forScene(Node* root);
	NB3DFunction()
	static void releaseScene(Node* root);
	explicit PhysicsWorld(Scene* scene);
	~PhysicsWorld() override;
	NB3DFunction()
	void step(float deltaTime);
	NB3DFunction()
	SharedPtr<RaycastHit> raycast(const Vector3& origin, const Vector3& direction, float maxDistance = 1000000.f, int layerMask = -1, bool includeTriggers = false);
	NB3DFunction()
	void syncTransforms();
	NB3DFunction()
	void stepFixed();
	NB3DFunction()
	static void setLayerCollision(int layerA, int layerB, bool enabled);
	NB3DFunction()
	std::vector<double> drainEvents();
	void registerBody(Rigidbody* body);
	void unregisterBody(Rigidbody* body);
	void attach(Collider* collider);
	void detach(Collider* collider);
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
