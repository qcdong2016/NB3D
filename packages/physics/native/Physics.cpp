#include "Physics.h"
#include "BoxCollider.h"
#include "SphereCollider.h"
#include "CapsuleCollider.h"

#include "Node.h"
#include <Jolt/Core/Factory.h>
#include <Jolt/Core/JobSystemThreadPool.h>
#include <Jolt/Core/TempAllocator.h>
#include <Jolt/Physics/Body/BodyCreationSettings.h>
#include <Jolt/Physics/Collision/Shape/BoxShape.h>
#include <Jolt/Physics/Collision/Shape/CapsuleShape.h>
#include <Jolt/Physics/Collision/Shape/SphereShape.h>
#include <Jolt/Physics/Collision/Shape/RotatedTranslatedShape.h>
#include <Jolt/Physics/PhysicsSystem.h>
#include <Jolt/RegisterTypes.h>
#include <algorithm>
#include <mutex>
#include <thread>
#include <unordered_map>

namespace {
constexpr JPH::ObjectLayer nonMoving = 0;
constexpr JPH::ObjectLayer moving = 1;
constexpr JPH::uint maxBodies = 65536;
constexpr JPH::uint maxBodyPairs = 65536;
constexpr JPH::uint maxContactConstraints = 10240;

class BroadPhaseLayers final : public JPH::BroadPhaseLayerInterface {
public:
	JPH::uint GetNumBroadPhaseLayers() const override { return 2; }
	JPH::BroadPhaseLayer GetBroadPhaseLayer(JPH::ObjectLayer layer) const override {
		return JPH::BroadPhaseLayer(layer);
	}
#if defined(JPH_EXTERNAL_PROFILE) || defined(JPH_PROFILE_ENABLED)
	const char* GetBroadPhaseLayerName(JPH::BroadPhaseLayer layer) const override {
		return layer == JPH::BroadPhaseLayer(nonMoving) ? "NonMoving" : "Moving";
	}
#endif
};

class ObjectVsBroadPhase final : public JPH::ObjectVsBroadPhaseLayerFilter {
public:
	bool ShouldCollide(JPH::ObjectLayer layer, JPH::BroadPhaseLayer broad) const override {
		return layer == moving || broad != JPH::BroadPhaseLayer(moving);
	}
};

class ObjectLayerPairs final : public JPH::ObjectLayerPairFilter {
public:
	bool ShouldCollide(JPH::ObjectLayer a, JPH::ObjectLayer b) const override {
		return a == moving || b == moving;
	}
};

BroadPhaseLayers broadLayers;
ObjectVsBroadPhase objectVsBroadPhase;
ObjectLayerPairs objectPairs;
std::mutex worldsMutex;
std::unordered_map<Scene*, SharedPtr<PhysicsWorld>> worlds;
std::once_flag joltInitialized;

void initializeJolt() {
	std::call_once(joltInitialized, [] {
		JPH::RegisterDefaultAllocator();
		JPH::Factory::sInstance = new JPH::Factory();
		JPH::RegisterTypes();
	});
}

JPH::RVec3 positionOf(Node* node) {
	const auto m = node->worldMatrix();
	return {m._41, m._42, m._43};
}

JPH::Quat rotationOf(Node* node) {
	const auto r = node->euler();
	return JPH::Quat::sRotation(JPH::Vec3::sAxisY(), r.y) *
		JPH::Quat::sRotation(JPH::Vec3::sAxisX(), r.x) * JPH::Quat::sRotation(JPH::Vec3::sAxisZ(), r.z);
}

JPH::RefConst<JPH::Shape> withCenter(JPH::RefConst<JPH::Shape> shape, Vector3 center) {
	if (center.x == 0.f && center.y == 0.f && center.z == 0.f) return shape;
	JPH::RotatedTranslatedShapeSettings settings(JPH::Vec3(center.x, center.y, center.z), JPH::Quat::sIdentity(), shape.GetPtr());
	auto result = settings.Create();
	return result.IsValid() ? JPH::RefConst<JPH::Shape>(result.Get()) : shape;
}
}

struct PhysicsWorld::Impl {
	JPH::PhysicsSystem system;
	JPH::TempAllocatorImpl allocator{10 * 1024 * 1024};
	JPH::JobSystemThreadPool jobs{JPH::cMaxPhysicsJobs, JPH::cMaxPhysicsBarriers,
		std::max(1, static_cast<int>(std::thread::hardware_concurrency()) - 1)};
	std::unordered_map<Rigidbody*, JPH::BodyID> bodies;
	std::unordered_map<Collider*, JPH::BodyID> staticBodies;
	float accumulator{};

	Impl() {
		system.Init(maxBodies, 0, maxBodyPairs, maxContactConstraints, broadLayers, objectVsBroadPhase, objectPairs);
		system.SetGravity(JPH::Vec3(0, -9.81f, 0));
	}
};

PhysicsWorld::PhysicsWorld(Scene* scene) : m_impl(std::make_unique<Impl>()), m_scene(scene) {}
PhysicsWorld::~PhysicsWorld() {
	if (!m_impl) return;
	for (const auto& [_, id] : m_impl->bodies) {
		if (id.IsInvalid()) continue;
		m_impl->system.GetBodyInterface().RemoveBody(id);
		m_impl->system.GetBodyInterface().DestroyBody(id);
	}
	for (auto& [body, _] : m_impl->bodies) {
		body->m_body = JPH::BodyID();
		body->m_world = nullptr;
		if (Node* node = body->getNode()) {
			for (int i = 0; i < node->componentCount(); ++i) {
				if (auto* collider = dynamic_cast<Collider*>(node->component(i))) collider->m_world = nullptr;
			}
		}
	}
	for (auto& [collider, _] : m_impl->staticBodies) collider->m_world = nullptr;
	for (const auto& [_, id] : m_impl->staticBodies) {
		m_impl->system.GetBodyInterface().RemoveBody(id);
		m_impl->system.GetBodyInterface().DestroyBody(id);
	}
}

SharedPtr<PhysicsWorld> PhysicsWorld::forScene(Node* root) {
	if (!root) return {};
	auto* scene = root->getScene();
	if (!scene) scene = dynamic_cast<Scene*>(root);
	if (!scene) return {};
	initializeJolt();
	std::lock_guard lock(worldsMutex);
	auto& world = worlds[scene];
	if (!world) world = makeShared<PhysicsWorld>(scene);
	return world;
}

void PhysicsWorld::releaseScene(Node* root) {
	if (!root) return;
	auto* scene = root->getScene();
	if (!scene) scene = dynamic_cast<Scene*>(root);
	if (!scene) return;
	std::lock_guard lock(worldsMutex);
	worlds.erase(scene);
}

JPH::BodyInterface& PhysicsWorld::bodies() { return m_impl->system.GetBodyInterface(); }

void PhysicsWorld::registerBody(Rigidbody* body) {
	if (!body || !body->getNode() || m_impl->bodies.contains(body)) return;
	Node* node = body->getNode();
	Collider* collider = nullptr;
	for (int i = 0; i < node->componentCount(); ++i)
		if ((collider = dynamic_cast<Collider*>(node->component(i)))) break;
	if (!collider) return;
	unregisterCollider(collider);
	auto shape = collider->createShape();
	if (!shape) return;
	const auto type = body->isKinematic ? JPH::EMotionType::Kinematic : JPH::EMotionType::Dynamic;
	const auto layer = body->isKinematic ? nonMoving : moving;
	JPH::BodyCreationSettings settings(shape, positionOf(node), rotationOf(node), type, layer);
	settings.mFriction = collider->friction;
	settings.mRestitution = collider->restitution;
	settings.mIsSensor = collider->isTrigger;
	settings.mLinearDamping = body->linearDamping;
	settings.mAngularDamping = body->angularDamping;
	settings.mGravityFactor = body->useGravity ? 1.f : 0.f;
	settings.mOverrideMassProperties = JPH::EOverrideMassProperties::CalculateInertia;
	settings.mMassPropertiesOverride.mMass = std::max(0.001f, body->mass);
	const auto id = bodies().CreateAndAddBody(settings, JPH::EActivation::Activate);
	if (id.IsInvalid()) return;
	body->m_body = id;
	m_impl->bodies.emplace(body, id);
}

void PhysicsWorld::unregisterBody(Rigidbody* body) {
	const auto it = m_impl->bodies.find(body);
	if (it == m_impl->bodies.end()) return;
	bodies().RemoveBody(it->second);
	bodies().DestroyBody(it->second);
	m_impl->bodies.erase(it);
	body->m_body = JPH::BodyID();
}

void PhysicsWorld::rebuild(Collider* collider) {
	if (!collider || !collider->getNode()) return;
	Node* node = collider->getNode();
	for (int i = 0; i < node->componentCount(); ++i) {
		auto* body = dynamic_cast<Rigidbody*>(node->component(i));
		if (body) { unregisterBody(body); registerBody(body); return; }
	}
	unregisterCollider(collider);
	registerCollider(collider);
}

void PhysicsWorld::registerCollider(Collider* collider) {
	if (!collider || !collider->getNode() || m_impl->staticBodies.contains(collider)) return;
	Node* node = collider->getNode();
	auto shape = collider->createShape();
	if (!shape) return;
	JPH::BodyCreationSettings settings(shape, positionOf(node), rotationOf(node), JPH::EMotionType::Static, nonMoving);
	settings.mIsSensor = collider->isTrigger;
	settings.mFriction = collider->friction;
	settings.mRestitution = collider->restitution;
	const auto id = bodies().CreateAndAddBody(settings, JPH::EActivation::DontActivate);
	if (!id.IsInvalid()) m_impl->staticBodies.emplace(collider, id);
}

void PhysicsWorld::unregisterCollider(Collider* collider) {
	const auto it = m_impl->staticBodies.find(collider);
	if (it == m_impl->staticBodies.end()) return;
	bodies().RemoveBody(it->second);
	bodies().DestroyBody(it->second);
	m_impl->staticBodies.erase(it);
}

void PhysicsWorld::step(float deltaTime) {
	if (!(deltaTime > 0.f)) return;
	constexpr float fixedStep = 1.f / 60.f;
	m_impl->accumulator = std::min(m_impl->accumulator + std::min(deltaTime, 0.25f), fixedStep * 5);
	while (m_impl->accumulator >= fixedStep) {
		m_impl->system.Update(fixedStep, 1, &m_impl->allocator, &m_impl->jobs);
		m_impl->accumulator -= fixedStep;
	}
	for (const auto& [body, id] : m_impl->bodies) {
		if (!body || body->isKinematic || !body->getNode()) continue;
		JPH::RVec3 position;
		JPH::Quat rotation;
		bodies().GetPositionAndRotation(id, position, rotation);
		Node* node = body->getNode();
		const auto euler = rotation.GetEulerAngles();
		node->setPosition({static_cast<float>(position.GetX()), static_cast<float>(position.GetY()), static_cast<float>(position.GetZ())});
		node->setEuler({euler.GetX(), euler.GetY(), euler.GetZ()});
	}
}

JPH::RefConst<JPH::Shape> Collider::createShape() const {
	return withCenter(new JPH::BoxShape(JPH::Vec3(std::max(size.x, 0.001f), std::max(size.y, 0.001f), std::max(size.z, 0.001f)) * 0.5f), center);
}
JPH::RefConst<JPH::Shape> BoxCollider::createShape() const { return Collider::createShape(); }
JPH::RefConst<JPH::Shape> SphereCollider::createShape() const { return withCenter(new JPH::SphereShape(std::max(radius, 0.001f)), center); }
JPH::RefConst<JPH::Shape> CapsuleCollider::createShape() const {
	return withCenter(new JPH::CapsuleShape(std::max(height * 0.5f - radius, 0.001f), std::max(radius, 0.001f)), center);
}

void BoxCollider::refreshShape() { if (m_world) m_world->rebuild(this); }
void SphereCollider::refreshShape() { if (m_world) m_world->rebuild(this); }
void CapsuleCollider::refreshShape() { if (m_world) m_world->rebuild(this); }

void Collider::onNodeSet(Node*) { if (m_world) m_world->rebuild(this); }
void Collider::onSceneSet(Scene* scene) {
	if (scene) { auto world = PhysicsWorld::forScene(getNode()); m_world = world.get(); m_world->rebuild(this); }
	else if (m_world) { m_world->unregisterCollider(this); m_world = nullptr; }
}
void Rigidbody::onNodeSet(Node*) { if (m_world) { m_world->unregisterBody(this); m_world->registerBody(this); } }
void Rigidbody::onSceneSet(Scene* scene) {
	if (scene) { auto world = PhysicsWorld::forScene(getNode()); m_world = world.get(); m_world->registerBody(this); }
	else if (m_world) {
		Node* node = getNode();
		m_world->unregisterBody(this);
		if (node) for (int i = 0; i < node->componentCount(); ++i)
			if (auto* collider = dynamic_cast<Collider*>(node->component(i))) m_world->registerCollider(collider);
		m_world = nullptr;
	}
}

Vector3 Rigidbody::getLinearVelocity() const {
	if (m_world && !m_body.IsInvalid()) {
		const auto v = m_world->bodies().GetLinearVelocity(m_body);
		return {v.GetX(), v.GetY(), v.GetZ()};
	}
	return {};
}
void Rigidbody::setLinearVelocity(const Vector3& velocity) {
	if (m_world && !m_body.IsInvalid())
		m_world->bodies().SetLinearVelocity(m_body, JPH::Vec3(velocity.x, velocity.y, velocity.z));
}
void Rigidbody::teleport(const Vector3& position) {
	if (!m_world || m_body.IsInvalid() || !getNode()) return;
	JPH::RVec3 currentPosition;
	JPH::Quat rotation;
	m_world->bodies().GetPositionAndRotation(m_body, currentPosition, rotation);
	m_world->bodies().SetPositionAndRotation(m_body,
		JPH::RVec3(position.x, position.y, position.z), rotation, JPH::EActivation::Activate);
	m_world->bodies().SetLinearVelocity(m_body, JPH::Vec3::sZero());
	m_world->bodies().SetAngularVelocity(m_body, JPH::Vec3::sZero());
	getNode()->setPosition(position);
}
void Rigidbody::addForce(const Vector3& force) {
	if (m_world && !m_body.IsInvalid())
		m_world->bodies().AddForce(m_body, JPH::Vec3(force.x, force.y, force.z));
}
void Rigidbody::addImpulse(const Vector3& impulse) {
	if (m_world && !m_body.IsInvalid())
		m_world->bodies().AddImpulse(m_body, JPH::Vec3(impulse.x, impulse.y, impulse.z));
}
