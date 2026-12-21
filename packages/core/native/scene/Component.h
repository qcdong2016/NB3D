#pragma once
#include "Ptr.h"
#include "RenderPass.h"
#include "math_types.hpp"
#include "Component.generated.h"

class Node;
class Scene;
class Bvh;
class Bvh;
struct SDL_GPUDevice;
struct SDL_GPUCommandBuffer;
struct SDL_GPURenderPass;

VibeClass({ EditorHidden: true })
class Component : public RefCounted
{
	GENERATED_BODY()
public:
	~Component() override;
	VibeFunction()
	Node* getNode() const { return m_node; }
	VibeFunction()
	int nodeIndex() const;
	Scene* getScene() const;
	void remove();
	void propertyChanged(const char* field = "");
	virtual void updateRender(double) {}
	virtual void prepareRender(Scene&, SDL_GPUDevice*) {}
	virtual void prepareView(Scene&, SDL_GPUCommandBuffer*, const Matrix&) {}

protected:
	friend class Node;
	virtual void onNodeSet(Node* node);
	virtual void onSceneSet(Scene* scene);
	void setNode(Node* node);

	Node* m_node = nullptr;
};

VibeClass({ EditorHidden: true })
class Drawable : public Component
{
	GENERATED_BODY()
public:
	void setDrawable(bool on);
	bool DrawableOn() const { return m_drawable; }
	void setPass(RenderPassKind p)
	{
		m_pass = p;
		m_mask = (uint8_t)(1u << (uint8_t)p);
	}
	void setPassMask(uint8_t mask)
	{
		m_mask = mask ? mask : 1;
		m_pass = (m_mask & 2) ? RenderPassKind::Transparent : RenderPassKind::Opaque;
	}
	uint8_t passMask() const { return m_mask; }
	bool hasPass(RenderPassKind p) const { return (m_mask & (uint8_t)(1u << (uint8_t)p)) != 0; }
	RenderPassKind pass() const { return m_pass; }
	void setOrder(int o) { m_order = o; }
	int Order() const { return m_order; }
	virtual AABB localBounds() const { return {}; }
	virtual AABB worldBounds() const;
	virtual void draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& viewProj, RenderPassKind bucket);
	void markMoved();

protected:
	void onSceneSet(Scene* scene) override;

private:
	friend class Scene;
	friend class Bvh;
	RenderPassKind m_pass = RenderPassKind::Opaque;
	int m_order = 0;
	int m_leaf = -1;
	Bvh* m_tree = nullptr;
	uint8_t m_mask = 1;
	bool m_drawable = false;
	bool m_dirty = false;
};
