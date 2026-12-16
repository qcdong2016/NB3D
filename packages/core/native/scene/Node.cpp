#include "Node.h"
#include "JsonReflect.h"
#include "Scene.h"
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstddef>
#include <cstring>

std::string Node::componentProperties(int i) const
{
	const auto* item = component(i);
	return item ? VibeJson::properties(item, item->getClass()).dump() : "";
}

bool Node::setComponentProperties(int i, std::string json)
{
	auto* item = component(i);
	if (!item) return false;
	const bool loaded = VibeJson::load(item, item->getClass(), std::string_view(json));
	item->propertyChanged();
	return loaded;
}

uint64_t Node::nextId()
{
	static std::atomic<uint64_t> next{1};
	return next.fetch_add(1, std::memory_order_relaxed);
}

void Node::notify(const char* kind, int index, int destination)
{
	if (m_scene && m_scene->observer)
		m_scene->observer->pending.push_back({m_id, kind, index, {}, destination});
}

void Node::notifyTarget(const char* kind)
{
	if (m_scene && m_scene->observer && m_scene->observer->target == m_id)
		notify(kind);
}

void Node::setEditorVisible(bool visible)
{
	if (m_editorVisible == visible) return;
	m_editorVisible = visible;
	if (!m_parent || !m_scene || !m_scene->observer) return;
	const auto& siblings = m_parent->m_children;
	const auto it = std::find_if(siblings.begin(), siblings.end(), [this](const auto& n) { return n.get() == this; });
	if (it != siblings.end()) m_parent->notify("visibility", static_cast<int>(it - siblings.begin()));
}

void Node::dirtyWorld()
{
	m_worldOk = false;
	if (m_scene)
		m_scene->noteMoved(this);
	for (const SharedPtr<Node>& c : m_children)
	{
		if (c)
			c->dirtyWorld();
	}
}

void Node::setLocal(const Matrix& m)
{
	m_local = m;
	dirtyWorld();
	notifyTarget("transform");
}

void Node::setAnimationPose(const AnimationPlayer* owner, const Matrix& pose)
{
	m_animationOwner = owner;
	m_animationPose = pose;
	dirtyWorld();
}

void Node::clearAnimationPose(const AnimationPlayer* owner)
{
	if (m_animationOwner != owner) return;
	m_animationOwner = nullptr;
	dirtyWorld();
}

void Node::setPosition(const Vector3& value)
{
	Matrix local = m_local;
	local._41 = value.x;
	local._42 = value.y;
	local._43 = value.z;
	setLocal(local);
}

Vector3 Node::scale() const
{
	const auto& m = m_local;
	const auto x = std::hypot(m._11, m._12, m._13);
	const auto y = std::hypot(m._21, m._22, m._23);
	const auto z = std::hypot(m._31, m._32, m._33);
	const auto det = m._11 * (m._22 * m._33 - m._23 * m._32)
		- m._21 * (m._12 * m._33 - m._13 * m._32) + m._31 * (m._12 * m._23 - m._13 * m._22);
	return {det < 0 ? -x : x, y, z};
}

Vector3 Node::euler() const
{
	const auto& m = m_local;
	const auto s = scale();
	if (!s.x || !s.y || !s.z) return {};
	const float pitch = std::atan2(-m._32, std::hypot(m._31, m._33));
	if (std::abs(m._32) > 0.999999f * s.z)
		return {pitch, std::atan2(-m._13 / s.x, m._11 / s.x), 0.f};
	return {pitch, std::atan2(m._31, m._33), std::atan2(m._12 / s.x, m._22 / s.y)};
}

void Node::setEuler(const Vector3& radians)
{
	setLocal(Matrix::translate(position()) * Matrix::rotateY(radians.y) * Matrix::rotateX(radians.x)
		* Matrix::rotateZ(radians.z) * Matrix::scale(scale()));
}

void Node::setScale(const Vector3& value)
{
	const auto current = scale();
	Matrix local = m_local;
	for (int axis = 0; axis < 3; ++axis)
	{
		if (current.v[axis] == 0.f) local.v[axis][axis] = value.v[axis];
		else glm_vec3_scale(local.v[axis], value.v[axis] / current.v[axis], local.v[axis]);
	}
	setLocal(local);
}

void Node::aim(const Vector3& dir, const Vector3& pos)
{
	vec3 d, fwd = {0.f, 0.f, 1.f};
	glm_vec3_copy((float*)dir.v, d);
	if (glm_vec3_norm(d) < 1e-4f)
		glm_vec3_copy(fwd, d);
	const Vector3 up = std::abs(d[1]) > 0.999f * glm_vec3_norm(d) ? Vector3(0.f, 0.f, 1.f) : Vector3(0.f, 1.f, 0.f);
	const auto size = scale();
	lookAt(pos, Vector3(pos.x + d[0], pos.y + d[1], pos.z + d[2]), up);
	setLocal(m_local * Matrix::scale(size));
}

void Node::lookAt(const Vector3& eye, const Vector3& target, const Vector3& up)
{
	Matrix view;
	glm_lookat_lh((float*)eye.v, (float*)target.v, (float*)up.v, view.v);
	setLocal(view.inverse());
}

Node* Node::find(const char* path) const
{
	if (!path || !path[0])
		return nullptr;
	const char* slash = std::strchr(path, '/');
	size_t n = slash ? (size_t)(slash - path) : std::strlen(path);
	if (!n)
		return nullptr;
	for (const SharedPtr<Node>& c : m_children)
	{
		if (!c || c->m_name.size() != n || std::memcmp(c->m_name.data(), path, n) != 0)
			continue;
		if (!slash || !slash[1])
			return c.get();
		return c->find(slash + 1);
	}
	return nullptr;
}

Matrix Node::worldMatrix() const
{
	if (m_worldOk)
		return m_world;
	const Matrix& pose = m_animationOwner ? m_animationPose : m_local;
	m_world = m_parent ? m_parent->worldMatrix() * pose : pose;
	m_worldOk = true;
	return m_world;
}

void Node::addChild(Node* child)
{
	if (!child || child == this)
		return;
	SharedPtr<Node> keep(child);
	for (Node* p = this; p; p = p->m_parent)
	{
		if (p == child)
			return;
	}
	if (child->m_parent == this)
		return;
	if (child->m_parent)
		child->removeFromParent();
	child->m_parent = this;
	child->dirtyWorld();
	m_children.push_back(keep);
	notify("insert", ChildCount() - 1);
	if (m_scene)
		child->enter(m_scene);
}

void Node::removeFromParent()
{
	if (!m_parent)
		return;
	SharedPtr<Node> keep(this);
	Node* p = m_parent;
	leave();
	m_parent = nullptr;
	dirtyWorld();
	auto& ch = p->m_children;
	for (size_t i = 0; i < ch.size(); ++i)
	{
		if (ch[i].get() == this)
		{
			ch.erase(ch.begin() + (ptrdiff_t)i);
			p->notify("remove", static_cast<int>(i));
			break;
		}
	}
}

bool Node::contains(Node* node) const
{
	for (const Node* current = node; current; current = current->m_parent)
		if (current == this) return true;
	return false;
}

bool Node::moveTo(Node* parent, int index)
{
	if (!m_parent || !parent || m_scene != parent->m_scene || contains(parent) ||
		index < 0 || index > parent->ChildCount()) return false;

	auto& siblings = m_parent->m_children;
	const auto source = std::find_if(siblings.begin(), siblings.end(), [this](const auto& node) {
		return node.get() == this;
	});
	if (source == siblings.end()) return false;
	const auto from = static_cast<int>(source - siblings.begin());
	if (m_parent == parent)
	{
		const auto destination = siblings.begin() + index;
		if (destination == source || destination == source + 1) return true;
		if (source < destination) std::rotate(source, source + 1, destination);
		else if (destination < source) std::rotate(destination, source, source + 1);
		parent->notify("move", from, from < index ? index - 1 : index);
		return true;
	}

	Matrix parentWorld = parent->worldMatrix();
	const float det = glm_mat4_det(parentWorld.v);
	if (det == 0.f || !std::isfinite(det)) return false;
	const Matrix newLocal = parentWorld.inverse() * worldMatrix();
	auto& destination = parent->m_children;
	destination.reserve(destination.size() + 1);
	auto node = std::move(*source);
	siblings.erase(source);
	m_parent->notify("remove", from);
	m_parent = parent;
	destination.insert(destination.begin() + index, std::move(node));
	parent->notify("insert", index);
	setLocal(newLocal);
	return true;
}

void Node::addComponent(Component* component)
{
	if (!component || component->getNode())
		return;
	m_components.emplace_back(component);
	component->setNode(this);
	notify("components");
}

void Node::removeComponent(Component* component)
{
	if (!component)
		return;
	for (size_t i = 0; i < m_components.size(); ++i)
	{
		if (m_components[i].get() != component)
			continue;
		SharedPtr<Component> keep = m_components[i];
		m_components.erase(m_components.begin() + (ptrdiff_t)i);
		keep->setNode(nullptr);
		notify("components");
		return;
	}
}

void Node::enter(Scene* scene)
{
	if (m_scene == scene)
		return;
	if (m_scene)
		leave();
	m_scene = scene;
	for (auto& c : m_components)
		c->onSceneSet(scene);
	for (auto& c : m_children)
		c->enter(scene);
}

void Node::leave()
{
	if (!m_scene)
		return;
	for (auto& c : m_children)
		c->leave();
	for (auto& c : m_components)
		c->onSceneSet(nullptr);
	m_scene = nullptr;
}

Node::~Node()
{
	leave();
	std::vector<SharedPtr<Component>> comps;
	comps.swap(m_components);
	for (auto& c : comps)
		c->setNode(nullptr);
	for (auto& c : m_children)
		c->m_parent = nullptr;
	m_children.clear();
}
