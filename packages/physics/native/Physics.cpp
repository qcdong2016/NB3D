#include "Profiler.h"
#include "Physics.h"
#include "App.h"
#include "Scene.h"
#include "BoxCollider.h"
#include "SphereCollider.h"
#include "CapsuleCollider.h"

#include "Node.h"
#include <Jolt/Core/Factory.h>
#include <Jolt/Core/JobSystemThreadPool.h>
#include <Jolt/Core/TempAllocator.h>
#include <Jolt/Physics/Body/BodyCreationSettings.h>
#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/CastResult.h>
#include <Jolt/Physics/Collision/ContactListener.h>
#include <Jolt/Physics/Collision/RayCast.h>
#include <Jolt/Physics/Collision/Shape/BoxShape.h>
#include <Jolt/Physics/Collision/Shape/CapsuleShape.h>
#include <Jolt/Physics/Collision/Shape/SphereShape.h>
#include <Jolt/Physics/Collision/Shape/RotatedTranslatedShape.h>
#include <Jolt/Physics/PhysicsSystem.h>
#include <Jolt/RegisterTypes.h>
#include <algorithm>
#include <array>
#include <mutex>
#include <thread>
#include <unordered_map>
#include <unordered_set>
#include <cmath>
#include <vector>

namespace {
constexpr JPH::ObjectLayer movingBase = 16;
constexpr JPH::uint maxBodies = 65536;
constexpr JPH::uint maxBodyPairs = 65536;
constexpr JPH::uint maxContactConstraints = 10240;
std::array<std::array<bool, 16>, 16> layerCollisions = [] {
	std::array<std::array<bool, 16>, 16> value{};
	for (auto& row : value) row.fill(true);
	return value;
}();

JPH::ObjectLayer objectLayer(bool moving, int category) {
	const auto layer = static_cast<JPH::ObjectLayer>(std::clamp(category, 0, 15));
	return moving ? static_cast<JPH::ObjectLayer>(movingBase + layer) : layer;
}

class BroadPhaseLayers final : public JPH::BroadPhaseLayerInterface {
public:
	JPH::uint GetNumBroadPhaseLayers() const override { return 2; }
	JPH::BroadPhaseLayer GetBroadPhaseLayer(JPH::ObjectLayer layer) const override {
		return JPH::BroadPhaseLayer(layer >= movingBase ? 1 : 0);
	}
#if defined(JPH_EXTERNAL_PROFILE) || defined(JPH_PROFILE_ENABLED)
	const char* GetBroadPhaseLayerName(JPH::BroadPhaseLayer layer) const override {
		return layer == JPH::BroadPhaseLayer(0) ? "NonMoving" : "Moving";
	}
#endif
};

class ObjectVsBroadPhase final : public JPH::ObjectVsBroadPhaseLayerFilter {
public:
	bool ShouldCollide(JPH::ObjectLayer layer, JPH::BroadPhaseLayer broad) const override {
		return layer >= movingBase || broad != JPH::BroadPhaseLayer(1);
	}
};

class ObjectLayerPairs final : public JPH::ObjectLayerPairFilter {
public:
	bool ShouldCollide(JPH::ObjectLayer a, JPH::ObjectLayer b) const override {
		if (a < movingBase && b < movingBase) return false;
		const auto categoryA = static_cast<size_t>(a % movingBase);
		const auto categoryB = static_cast<size_t>(b % movingBase);
		return layerCollisions[categoryA][categoryB] && layerCollisions[categoryB][categoryA];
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
	struct ContactKey {
		uint32_t a{};
		uint32_t b{};
		bool operator==(const ContactKey&) const = default;
	};
	struct ContactHash {
		size_t operator()(ContactKey key) const { return (static_cast<size_t>(key.a) << 32) ^ key.b; }
	};
	struct Contact {
		uint64_t nodeA{};
		uint64_t nodeB{};
		bool trigger{};
	};
	struct Listener final : JPH::ContactListener {
		std::mutex mutex;
		std::unordered_map<ContactKey, Contact, ContactHash> active;
		std::unordered_map<ContactKey, Contact, ContactHash> seen;
		struct Event { ContactKind kind; uint64_t a, b; };
		std::vector<Event> events;
		static ContactKey key(const JPH::Body& a, const JPH::Body& b) {
			auto first = a.GetID().GetIndexAndSequenceNumber();
			auto second = b.GetID().GetIndexAndSequenceNumber();
			if (first > second) std::swap(first, second);
			return {first, second};
		}
		static Contact contact(const JPH::Body& a, const JPH::Body& b) {
			return {a.GetUserData(), b.GetUserData(), a.IsSensor() || b.IsSensor()};
		}
		void beginStep() {
			std::lock_guard lock(mutex);
			seen.clear();
		}
		void OnContactAdded(const JPH::Body& a, const JPH::Body& b,
			const JPH::ContactManifold&, JPH::ContactSettings&) override {
			std::lock_guard lock(mutex);
			seen[key(a, b)] = contact(a, b);
		}
		void OnContactPersisted(const JPH::Body& a, const JPH::Body& b,
			const JPH::ContactManifold&, JPH::ContactSettings&) override {
			std::lock_guard lock(mutex);
			seen[key(a, b)] = contact(a, b);
		}
		void finishStep() {
			std::lock_guard lock(mutex);
			for (const auto& [pair, contact] : seen) {
				if (active.contains(pair)) continue;
				events.push_back({contact.trigger ? ContactKind::TriggerEnter : ContactKind::CollisionEnter, contact.nodeA, contact.nodeB});
			}
			for (const auto& [pair, contact] : active) {
				if (seen.contains(pair)) continue;
				events.push_back({contact.trigger ? ContactKind::TriggerExit : ContactKind::CollisionExit, contact.nodeA, contact.nodeB});
			}
			active = seen;
		}
	};
	JPH::PhysicsSystem system;
	Listener listener;
	JPH::TempAllocatorImpl allocator{10 * 1024 * 1024};
	JPH::JobSystemThreadPool jobs{JPH::cMaxPhysicsJobs, JPH::cMaxPhysicsBarriers,
		std::max(1, static_cast<int>(std::thread::hardware_concurrency()) - 1)};
	std::unordered_map<Rigidbody*, JPH::BodyID> bodies;
	std::unordered_map<Collider*, JPH::BodyID> staticBodies;
	std::unordered_set<Collider*> colliders;
	std::unordered_map<JPH::BodyID, Component*> owners;
	std::unordered_map<CharacterController*, JPH::CharacterVirtual*> characters;

	Impl() {
		system.Init(maxBodies, 0, maxBodyPairs, maxContactConstraints, broadLayers, objectVsBroadPhase, objectPairs);
		system.SetGravity(JPH::Vec3(0, -9.81f, 0));
		system.SetContactListener(&listener);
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
	}
	for (auto* collider : m_impl->colliders) collider->m_world = nullptr;
	for (auto& [controller, _] : m_impl->characters) {
		controller->m_world = nullptr;
		controller->m_character.reset();
	}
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
	{
		auto* candidate = dynamic_cast<Collider*>(node->component(i));
		if (candidate && !candidate->getStaticOnly()) { collider = candidate; break; }
	}
	if (!collider) return;
	unregisterCollider(collider);
	auto shape = collider->createShape();
	if (!shape) return;
	const auto type = body->isKinematic ? JPH::EMotionType::Kinematic : JPH::EMotionType::Dynamic;
	const auto layer = objectLayer(!body->isKinematic, collider->collisionLayer());
	JPH::BodyCreationSettings settings(shape, positionOf(node), rotationOf(node), type, layer);
	settings.mFriction = collider->friction;
	settings.mRestitution = collider->restitution;
	settings.mIsSensor = collider->isTrigger();
	settings.mUserData = node->id();
	settings.mLinearDamping = body->linearDamping;
	settings.mAngularDamping = body->angularDamping;
	settings.mGravityFactor = body->useGravity ? 1.f : 0.f;
	settings.mOverrideMassProperties = JPH::EOverrideMassProperties::CalculateInertia;
	settings.mMassPropertiesOverride.mMass = std::max(0.001f, body->mass);
	const auto id = bodies().CreateAndAddBody(settings, JPH::EActivation::Activate);
	if (id.IsInvalid()) return;
	body->m_body = id;
	m_impl->bodies.emplace(body, id);
	m_impl->owners.emplace(id, collider);
}

void PhysicsWorld::unregisterBody(Rigidbody* body) {
	const auto it = m_impl->bodies.find(body);
	if (it == m_impl->bodies.end()) return;
	m_impl->owners.erase(it->second);
	bodies().RemoveBody(it->second);
	bodies().DestroyBody(it->second);
	m_impl->bodies.erase(it);
	body->m_body = JPH::BodyID();
}

void PhysicsWorld::attach(Collider* collider) {
	m_impl->colliders.insert(collider);
	if (!collider->getStaticOnly()) rebuild(collider);
}

void PhysicsWorld::detach(Collider* collider) {
	m_impl->colliders.erase(collider);
	unregisterCollider(collider);
	if (auto* body = collider->getNode()->getComponent<Rigidbody>()) {
		auto it = m_impl->owners.find(body->m_body);
		if (it != m_impl->owners.end() && it->second == collider) unregisterBody(body);
	}
}

void PhysicsWorld::rebuild(Collider* collider) {
	if (!collider || !collider->getNode()) return;
	if (collider->getStaticOnly()) {
		collider->synchronize();
		unregisterCollider(collider);
		registerCollider(collider);
		return;
	}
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
	const auto rotation = collider->bodyRotation();
	JPH::BodyCreationSettings settings(shape, positionOf(node), rotation, JPH::EMotionType::Static,
		objectLayer(false, collider->collisionLayer()));
	settings.mIsSensor = collider->isTrigger();
	settings.mUserData = node->id();
	settings.mFriction = collider->friction;
	settings.mRestitution = collider->restitution;
	const auto id = bodies().CreateAndAddBody(settings, JPH::EActivation::DontActivate);
	if (!id.IsInvalid()) {
		m_impl->staticBodies.emplace(collider, id);
		m_impl->owners.emplace(id, collider);
	}
}

void PhysicsWorld::unregisterCollider(Collider* collider) {
	const auto it = m_impl->staticBodies.find(collider);
	if (it == m_impl->staticBodies.end()) return;
	m_impl->owners.erase(it->second);
	bodies().RemoveBody(it->second);
	bodies().DestroyBody(it->second);
	m_impl->staticBodies.erase(it);
}

void PhysicsWorld::registerCharacter(CharacterController* controller) {
	if (!controller || !controller->getNode() || m_impl->characters.contains(controller)) return;
	controller->m_world = this;
	JPH::CharacterVirtualSettings settings;
	settings.mEnhancedInternalEdgeRemoval = true;
	settings.mInnerBodyLayer = objectLayer(true, controller->collisionLayer());
	settings.mMaxCollisionIterations = static_cast<JPH::uint>(std::clamp(controller->maxSlideIterations, 1, 10));
	settings.mCharacterPadding = std::clamp(controller->safeMargin, 0.f, 0.2f);
	settings.mMaxSlopeAngle = JPH::DegreesToRadians(std::clamp(controller->maxSlopeAngle, 0.f, 89.f));
	const float capsuleHalfCylinder = std::max(0.01f, controller->height * 0.5f - controller->radius);
	const float capsuleRadius = std::max(0.01f, controller->radius);
	settings.mShape = new JPH::CapsuleShape(capsuleHalfCylinder, capsuleRadius);
	settings.mInnerBodyShape = settings.mShape;
	settings.mSupportingVolume = JPH::Plane(JPH::Vec3::sAxisY(), capsuleHalfCylinder);
	const auto position = positionOf(controller->getNode());
	auto character = std::make_unique<JPH::CharacterVirtual>(&settings, position, rotationOf(controller->getNode()),
		controller->getNode()->id(), &m_impl->system);
	controller->m_character = std::move(character);
	m_impl->characters.emplace(controller, controller->m_character.get());
	m_impl->owners.emplace(controller->m_character->GetInnerBodyID(), controller);
}

void PhysicsWorld::unregisterCharacter(CharacterController* controller) {
	if (!controller) return;
	if (controller->m_character) {
		m_impl->owners.erase(controller->m_character->GetInnerBodyID());
		m_impl->characters.erase(controller);
		controller->m_character.reset();
	}
	controller->m_world = nullptr;
}

class PhysicsSimulation final : public System
{
public:
	SharedPtr<PhysicsWorld> world;

	void onStart(Game& game) override { world = PhysicsWorld::forScene(game.root()); }
	void onUpdate(Game& game, UpdatePhase phase, double dt) override
	{
		if (!world) return;
		if (phase == UpdatePhase::FixedUpdate) world->stepFixed(static_cast<float>(dt));
		else world->dispatchEvents(game);
	}
	void onRelease(Game& game) override
	{
		PhysicsWorld::releaseScene(game.scene());
		world = nullptr;
	}
};

void physics_init(App& app)
{
	initializeJolt();
	app.registerSystem<PhysicsSimulation>({UpdatePhase::FixedUpdate, UpdatePhase::PostFixedUpdate});
	app.addShutdownHook([] {
		std::lock_guard lock(worldsMutex);
		worlds.clear();
	});
}

void PhysicsWorld::dispatchEvents(Game& game)
{
	// Jolt has finished its worker jobs. Snapshot both ends before scripts can detach nodes.
	auto events = std::move(m_impl->listener.events);
	m_impl->listener.events.clear();
	if (events.empty()) return;
	std::unordered_map<uint64_t, SharedPtr<Node>> nodes;
	const auto visit = [&](auto& self, Node* node) -> void {
		nodes.try_emplace(node->id(), node);
		for (int i = 0; i < node->childCount(); ++i) self(self, node->child(i));
	};
	visit(visit, game.root());
	for (const auto& event : events)
	{
		const auto a = nodes.find(event.a), b = nodes.find(event.b);
		if (a == nodes.end() || b == nodes.end()) continue;
		game.emitContact(event.kind, a->second.get(), b->second.get());
	}
}

void PhysicsWorld::stepFixed(float fixedStep) {
	NB3D_PROFILE_SCOPE(Physics);
	syncTransforms();
	m_impl->listener.beginStep();
	m_impl->system.Update(fixedStep, 1, &m_impl->allocator, &m_impl->jobs);
	m_impl->listener.finishStep();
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
	for (const auto& [controller, character] : m_impl->characters) {
		if (!controller || !character || !controller->getNode()) continue;
		JPH::Vec3 up(controller->upDirection.x, controller->upDirection.y, controller->upDirection.z);
		if (up.LengthSq() < 1.0e-6f) up = JPH::Vec3::sAxisY();
		else up = up.Normalized();
		character->SetUp(up);
		const JPH::Vec3 pending(controller->m_pendingDisplacement.x, controller->m_pendingDisplacement.y,
			controller->m_pendingDisplacement.z);
		controller->m_pendingDisplacement = {};
		const JPH::Vec3 requestedVelocity = pending / fixedStep;
		const JPH::Vec3 requestedVertical = up * requestedVelocity.Dot(up);
		JPH::Vec3 velocity = character->GetLinearVelocity();
		const JPH::Vec3 requestedHorizontal = controller->m_hasMoveRequest
			? requestedVelocity - requestedVertical : velocity - up * velocity.Dot(up);
		controller->m_hasMoveRequest = false;
		float verticalSpeed = velocity.Dot(up);
		const bool onGround = character->GetGroundState() == JPH::CharacterBase::EGroundState::OnGround;
		const JPH::Vec3 gravity = m_impl->system.GetGravity();
		const float gravityScale = std::clamp(controller->gravityScale, 0.f, 5.f);
		if (onGround && verticalSpeed <= 0.f && requestedVertical.Dot(up) <= 0.f) {
			verticalSpeed = 0.f;
		} else {
			verticalSpeed += requestedVertical.Dot(up) + gravity.Dot(up) * gravityScale * fixedStep;
		}
		const JPH::Vec3 groundVelocity = onGround ? character->GetGroundVelocity() : JPH::Vec3::sZero();
		velocity = requestedHorizontal + groundVelocity + up * verticalSpeed;
		if (!onGround) velocity += (gravity - up * gravity.Dot(up)) * gravityScale * fixedStep;
		character->SetLinearVelocity(velocity);
		character->SetMaxSlopeAngle(JPH::DegreesToRadians(std::clamp(controller->maxSlopeAngle, 0.f, 89.f)));
		character->SetSupportingVolume(JPH::Plane(JPH::Vec3::sAxisY(),
			std::max(0.01f, controller->height * 0.5f - controller->radius)));
		JPH::CharacterVirtual::ExtendedUpdateSettings updateSettings;
		const float snapLength = std::clamp(controller->floorSnapLength, 0.f, 1.f);
		updateSettings.mStickToFloorStepDown = -up * snapLength;
		updateSettings.mWalkStairsStepUp = up * std::clamp(controller->stepOffset, 0.f, 2.f);
		updateSettings.mWalkStairsStepDownExtra = -up * snapLength;
		const auto layer = objectLayer(true, controller->collisionLayer());
		const auto broadPhaseFilter = m_impl->system.GetDefaultBroadPhaseLayerFilter(layer);
		const auto objectLayerFilter = m_impl->system.GetDefaultLayerFilter(layer);
		JPH::BodyFilter bodyFilter;
		JPH::ShapeFilter shapeFilter;
		character->ExtendedUpdate(fixedStep,
			gravity * gravityScale, updateSettings,
			broadPhaseFilter, objectLayerFilter, bodyFilter, shapeFilter, m_impl->allocator);
		if (controller->floorStopOnSlope && character->GetGroundState() == JPH::CharacterBase::EGroundState::OnGround &&
			requestedHorizontal.LengthSq() < 1.0e-6f) {
			const auto normal = character->GetGroundNormal();
			if (normal.Dot(up) < 0.9999f) character->SetLinearVelocity(character->GetGroundVelocity());
		}
		const auto position = character->GetPosition();
		// A virtual character resolves translation. Gameplay owns the facing of its upright capsule.
		controller->getNode()->setPosition({static_cast<float>(position.GetX()), static_cast<float>(position.GetY()), static_cast<float>(position.GetZ())});
	}
}

void PhysicsWorld::setLayerCollision(int layerA, int layerB, bool enabled) {
	if (layerA < 0 || layerA >= 16 || layerB < 0 || layerB >= 16) return;
	layerCollisions[static_cast<size_t>(layerA)][static_cast<size_t>(layerB)] = enabled;
	layerCollisions[static_cast<size_t>(layerB)][static_cast<size_t>(layerA)] = enabled;
}

JPH::Quat Collider::bodyRotation() const { return rotationOf(getNode()); }
JPH::RefConst<JPH::Shape> BoxCollider::createShape() const {
	return withCenter(new JPH::BoxShape(JPH::Vec3(std::max(size.x, 0.001f), std::max(size.y, 0.001f), std::max(size.z, 0.001f)) * 0.5f), center);
}
JPH::RefConst<JPH::Shape> SphereCollider::createShape() const { return withCenter(new JPH::SphereShape(std::max(radius, 0.001f)), center); }
JPH::RefConst<JPH::Shape> CapsuleCollider::createShape() const {
	return withCenter(new JPH::CapsuleShape(std::max(height * 0.5f - radius, 0.001f), std::max(radius, 0.001f)), center);
}

void BoxCollider::refreshShape() { if (m_world) m_world->rebuild(this); }
void SphereCollider::refreshShape() { if (m_world) m_world->rebuild(this); }
void CapsuleCollider::refreshShape() { if (m_world) m_world->rebuild(this); }

void Collider::onNodeSet(Node*) { if (m_world) m_world->rebuild(this); }
void Collider::onSceneSet(Scene* scene) {
	if (scene) { auto world = PhysicsWorld::forScene(getNode()); m_world = world.get(); m_world->attach(this); }
	else if (m_world) { m_world->detach(this); m_world = nullptr; }
}

void Collider::setTrigger(bool value) {
	if (m_isTrigger == value) return;
	m_isTrigger = value;
	if (m_world) m_world->rebuild(this);
}

void Collider::setCollisionLayer(int value) {
	value = std::clamp(value, 0, 15);
	if (m_collisionLayer == value) return;
	m_collisionLayer = value;
	if (m_world) m_world->rebuild(this);
}
void Rigidbody::onNodeSet(Node*) { if (m_world) { m_world->unregisterBody(this); m_world->registerBody(this); } }
void Rigidbody::onSceneSet(Scene* scene) {
	if (scene) { auto world = PhysicsWorld::forScene(getNode()); m_world = world.get(); m_world->registerBody(this); }
	else if (m_world) {
		Node* node = getNode();
		m_world->unregisterBody(this);
		if (node) for (int i = 0; i < node->componentCount(); ++i)
			if (auto* collider = dynamic_cast<Collider*>(node->component(i)); collider && collider->m_world == m_world) m_world->registerCollider(collider);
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

void CharacterController::onSceneSet(Scene* scene) {
	if (scene) {
		auto world = PhysicsWorld::forScene(getNode());
		m_world = world.get();
		if (m_world) m_world->registerCharacter(this);
	} else if (m_world) m_world->unregisterCharacter(this);
}

void CharacterController::setCollisionLayer(int value) {
	value = std::clamp(value, 0, 15);
	if (m_collisionLayer == value) return;
	m_collisionLayer = value;
	if (!m_world) return;
	PhysicsWorld* world = m_world;
	world->unregisterCharacter(this);
	world->registerCharacter(this);
}

bool CharacterController::isGrounded() const {
	return m_character && m_character->GetGroundState() == JPH::CharacterBase::EGroundState::OnGround;
}

bool CharacterController::isOnWall() const {
	if (!m_character) return false;
	JPH::Vec3 up(upDirection.x, upDirection.y, upDirection.z);
	if (up.LengthSq() < 1.0e-6f) up = JPH::Vec3::sAxisY();
	else up = up.Normalized();
	const float floorCosine = std::cos(JPH::DegreesToRadians(std::clamp(maxSlopeAngle, 0.f, 89.f)));
	for (const auto& contact : m_character->GetActiveContacts()) {
		if (!contact.mHadCollision) continue;
		const float upDot = contact.mContactNormal.Dot(up);
		if (upDot < floorCosine && upDot > -floorCosine) return true;
	}
	return false;
}

bool CharacterController::isOnCeiling() const {
	if (!m_character) return false;
	JPH::Vec3 up(upDirection.x, upDirection.y, upDirection.z);
	if (up.LengthSq() < 1.0e-6f) up = JPH::Vec3::sAxisY();
	else up = up.Normalized();
	const float floorCosine = std::cos(JPH::DegreesToRadians(std::clamp(maxSlopeAngle, 0.f, 89.f)));
	for (const auto& contact : m_character->GetActiveContacts())
		if (contact.mHadCollision && contact.mContactNormal.Dot(up) <= -floorCosine) return true;
	return false;
}

Vector3 CharacterController::velocity() const {
	if (!m_character) return {};
	const auto v = m_character->GetLinearVelocity();
	return {v.GetX(), v.GetY(), v.GetZ()};
}

void CharacterController::setVelocity(const Vector3& value) {
	if (m_character) m_character->SetLinearVelocity(JPH::Vec3(value.x, value.y, value.z));
}

void CharacterController::move(const Vector3& value) {
	if (!m_character) return;
	m_pendingDisplacement.x += value.x;
	m_pendingDisplacement.y += value.y;
	m_pendingDisplacement.z += value.z;
	m_hasMoveRequest = true;
}

void CharacterController::jump(float speed) {
	if (!m_character || m_character->GetGroundState() != JPH::CharacterBase::EGroundState::OnGround) return;
	const auto current = m_character->GetLinearVelocity();
	JPH::Vec3 up(upDirection.x, upDirection.y, upDirection.z);
	if (up.LengthSq() < 1.0e-6f) up = JPH::Vec3::sAxisY();
	else up = up.Normalized();
	m_character->SetLinearVelocity(current - up * current.Dot(up) + up * std::max(0.f, speed));
}

void CharacterController::teleport(const Vector3& position) {
	if (!m_character) return;
	m_character->SetPosition(JPH::RVec3(position.x, position.y, position.z));
	m_character->SetLinearVelocity(JPH::Vec3::sZero());
	m_pendingDisplacement = {};
	m_hasMoveRequest = false;
}

void PhysicsWorld::syncTransforms()
{
	// Coalesce edits between queries and fixed steps, including changes propagated
	// to a neighboring terrain. A missing source can be supplied after attachment.
	for (auto* surface : m_impl->colliders) {
		if (!surface->getStaticOnly()) continue;
		const bool changed = surface->synchronize();
		const auto it = m_impl->staticBodies.find(surface);
		if (it == m_impl->staticBodies.end()) {
			// A reattached node may still have valid cached geometry.
			registerCollider(surface);
		} else if (changed) {
			const auto shape = surface->createShape();
			if (shape) bodies().SetShape(it->second, shape.GetPtr(), false, JPH::EActivation::DontActivate);
			else unregisterCollider(surface);
		}
	}
	for (const auto& [collider, id] : m_impl->staticBodies) {
		auto* node = collider->getNode();
		const auto rotation = collider->bodyRotation();
		bodies().SetPositionAndRotationWhenChanged(id, positionOf(node), rotation, JPH::EActivation::DontActivate);
	}
}

SharedPtr<RaycastHit> PhysicsWorld::raycast(const Vector3& origin, const Vector3& direction, float maxDistance,
	int layerMask, bool includeTriggers)
{
	const float length = std::hypot(direction.x, direction.y, direction.z);
	if (!(length > 0 && maxDistance > 0) || !std::isfinite(length) || !std::isfinite(maxDistance) ||
		!std::isfinite(origin.x) || !std::isfinite(origin.y) || !std::isfinite(origin.z) || !layerMask) return {};
	syncTransforms();
	struct Filter final : JPH::BodyFilter {
		uint32_t mask;
		bool sensors;
		bool ShouldCollideLocked(const JPH::Body& body) const override {
			return (sensors || !body.IsSensor()) && (mask & (1u << (body.GetObjectLayer() % movingBase)));
		}
	} filter;
	filter.mask = uint32_t(layerMask);
	filter.sensors = includeTriggers;
	const JPH::RRayCast ray({origin.x, origin.y, origin.z},
		JPH::Vec3(direction.x / length, direction.y / length, direction.z / length) * maxDistance);
	JPH::RayCastResult result;
	if (!m_impl->system.GetNarrowPhaseQuery().CastRay(ray, result, {}, {}, filter)) return {};
	const auto owner = m_impl->owners.find(result.mBodyID);
	if (owner == m_impl->owners.end()) return {};
	JPH::BodyLockRead lock(m_impl->system.GetBodyLockInterface(), result.mBodyID);
	if (!lock.Succeeded()) return {};
	const auto point = ray.GetPointOnRay(result.mFraction);
	const auto normal = lock.GetBody().GetWorldSpaceSurfaceNormal(result.mSubShapeID2, point);
	auto hit = makeShared<RaycastHit>();
	hit->m_node.reset(owner->second->getNode());
	hit->m_collider.reset(dynamic_cast<Collider*>(owner->second));
	hit->distance = result.mFraction * maxDistance;
	hit->point = {float(point.GetX()), float(point.GetY()), float(point.GetZ())};
	hit->normal = {normal.GetX(), normal.GetY(), normal.GetZ()};
	return hit;
}

SharedPtr<RaycastHit> Physics::raycast(const Vector3& origin, const Vector3& direction, float maxDistance,
	int layerMask, bool includeTriggers)
{
	SharedPtr<PhysicsWorld> world;
	if (auto* game = App::get()->currentGame())
		if (auto* physics = game->system<PhysicsSimulation>()) world = physics->world;
	if (!world)
	{
		auto* view = App::get()->defaultViewport();
		world = PhysicsWorld::forScene(view ? view->sceneRoot() : nullptr);
	}
	return world ? world->raycast(origin, direction, maxDistance, layerMask, includeTriggers) : nullptr;
}
