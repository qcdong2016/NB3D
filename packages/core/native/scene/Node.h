#pragma once
#include "Component.h"
#include "Ptr.h"
#include "math_types.hpp"
#include <cstdint>
#include <string>
#include <vector>
#include "Node.generated.h"

class Scene;
class AnimationPlayer;

VibeClass()
class Node : public RefCounted
{
	GENERATED_BODY()
public:
	~Node() override;
	VibeFunction()
	void addChild(Node* child);
	// Move an existing node before the given slot in the destination's current child list.
	// The last slot appends the node. Moving between parents preserves world space.
	VibeFunction()
	bool moveTo(Node* parent, int index);
	VibeFunction()
	bool contains(Node* node) const;
	VibeFunction()
	uint64_t id() const { return m_id; }
	VibeProperty({ Name: "layer", Type: "int", Get: "layer", Set: "setLayer", EditAnywhere: false });
	int layer() const { return m_layer; }
	void setLayer(int index)
	{
		if (index < 0 || index >= 32 || index == m_layer) return;
		m_layer = index;
		notifyTarget("layer");
	}
	VibeFunction()
	bool editorVisible() const { return m_editorVisible; }
	VibeFunction()
	void setEditorVisible(bool visible);
	VibeFunction()
	void removeFromParent();
	VibeFunction()
	void addComponent(Component* component);
	void removeComponent(Component* component);
	VibeFunction()
	int componentCount() const { return (int)m_components.size(); }
	VibeFunction()
	Component* component(int i) const { return i >= 0 && i < componentCount() ? m_components[i].get() : nullptr; }
	VibeFunction()
	std::string componentProperties(int i) const;
	VibeFunction()
	bool setComponentProperties(int i, std::string json);
	VibeFunction()
	std::string componentType(int i) const
	{
		const auto* item = component(i);
		return item ? item->getClass()->name : "";
	}
	VibeFunction({ Type: "Component", New: true, Call: "self->createComponent<@type>()" })
	template <class T> SharedPtr<T> createComponent();
	template <class T> T* getComponent() const;
	VibeFunction()
	void setLocal(const Matrix& m);
	VibeFunction()
	const Matrix& local() const { return m_local; }
	void aim(const Vector3& dir, const Vector3& pos);
	VibeFunction()
	void lookAt(const Vector3& eye, const Vector3& target, const Vector3& up = Vector3(0.f, 1.f, 0.f));
	VibeFunction()
	Matrix worldMatrix() const;
	VibeFunction()
	Node* parent() const { return Parent(); }
	Node* Parent() const { return m_parent; }
	VibeFunction()
	void setName(const std::string& name)
	{
		if (m_name == name) return;
		m_name = name;
		notify("name");
	}
	VibeFunction()
	const std::string& name() const { return m_name; }
	Node* find(const char* path) const;
	Node* FindChild(const char* name) const { return find(name); }
	Scene* getScene() const { return m_scene; }
	int ChildCount() const { return (int)m_children.size(); }
	VibeFunction()
	int childCount() const { return ChildCount(); }
	VibeFunction()
	Node* child(int i) const { return i >= 0 && i < (int)m_children.size() ? m_children[i].get() : nullptr; }
	// The local matrix is authoritative for script writes, gizmos and reparenting.
	VibeProperty({ Name: "position", Type: "Vector3", Get: "position", Set: "setPosition" });
	Vector3 position() const { return {m_local._41, m_local._42, m_local._43}; }
	void setPosition(const Vector3& position);
	VibeProperty({ Name: "euler", Type: "Vector3", Get: "euler", Set: "setEuler" });
	Vector3 euler() const;
	void setEuler(const Vector3& radians);
	VibeProperty({ Name: "scale", Type: "Vector3", Get: "scale", Set: "setScale" });
	Vector3 scale() const;
	void setScale(const Vector3& scale);

private:
	friend class Scene;
	friend class AnimationPlayer;
	void setAnimationPose(const AnimationPlayer* owner, const Matrix& pose);
	void clearAnimationPose(const AnimationPlayer* owner);
	void enter(Scene* scene);
	void leave();

	void dirtyWorld();
	void notify(const char* kind, int index = -1, int destination = -1);
	void notifyTarget(const char* kind);
	static uint64_t nextId();

	const uint64_t m_id = nextId();
	int m_layer{};
	bool m_editorVisible = true;
	std::string m_name;
	Node* m_parent = nullptr;
	Scene* m_scene = nullptr;
	std::vector<SharedPtr<Node>> m_children;
	std::vector<SharedPtr<Component>> m_components;
	Matrix m_local;
	Matrix m_animationPose;
	const AnimationPlayer* m_animationOwner = nullptr;
	mutable Matrix m_world;
	mutable bool m_worldOk = false;
};

template <class T> SharedPtr<T> Node::createComponent()
{
	SharedPtr<T> created = makeShared<T>();
	addComponent(created.get());
	return created;
}

template <class T> T* Node::getComponent() const
{
	for (const SharedPtr<Component>& c : m_components)
	{
		if (T* t = dynamic_cast<T*>(c.get()))
			return t;
	}
	return nullptr;
}
