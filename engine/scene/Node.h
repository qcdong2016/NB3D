#pragma once
#include "Component.h"
#include "Ptr.h"
#include "StandardMaterial.h"
#include "math_types.hpp"
#include <cstdint>
#include <string>
#include <vector>
#include "Node.generated.h"

class Scene;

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
	VibeFunction()
	bool editorVisible() const { return m_editorVisible; }
	VibeFunction()
	void setEditorVisible(bool visible) { m_editorVisible = visible; }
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
	void setMeshMaterial(StandardMaterial* material = nullptr) { m_meshMaterial = material; }
	VibeFunction()
	StandardMaterial* meshMaterial() const { return m_meshMaterial.get(); }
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
	template <class T> T* createComponent();
	template <class T> T* getComponent() const;
	VibeFunction()
	void setLocal(const Matrix& m);
	VibeFunction()
	const Matrix& local() const { return m_local; }
	void applyTransform();
	void aim(const Vector3& dir, const Vector3& pos);
	VibeFunction()
	void lookAt(const Vector3& eye, const Vector3& target, const Vector3& up = Vector3(0.f, 1.f, 0.f));
	VibeFunction()
	Matrix worldMatrix() const;
	Node* Parent() const { return m_parent; }
	VibeFunction()
	void setName(const std::string& name) { m_name = name; }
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
	VibeProperty()
	Vector3 position{};
	VibeProperty()
	Vector3 euler{};
	VibeProperty()
	Vector3 scale{1.f, 1.f, 1.f};

private:
	friend class Scene;
	void enter(Scene* scene);
	void leave();

	void dirtyWorld();
	static uint64_t nextId();

	const uint64_t m_id = nextId();
	bool m_editorVisible = true;
	std::string m_name;
	Node* m_parent = nullptr;
	Scene* m_scene = nullptr;
	std::vector<SharedPtr<Node>> m_children;
	std::vector<SharedPtr<Component>> m_components;
	SharedPtr<StandardMaterial> m_meshMaterial;
	Matrix m_local;
	mutable Matrix m_world;
	mutable bool m_worldOk = false;
};

template <class T> T* Node::createComponent()
{
	SharedPtr<T> created = makeShared<T>();
	addComponent(created.get());
	return created.get();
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
