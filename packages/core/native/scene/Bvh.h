#pragma once
#include "Component.h"
#include <vector>

class Drawable;

class Bvh : public Component
{
public:
	void insert(Drawable* d);
	void remove(Drawable* d);
	void touch(Drawable* d);
	void sync();
	void query(const vec4 planes[6], std::vector<Drawable*>& out);
	void queryBox(const AABB& box, std::vector<Drawable*>& out);

private:
	struct Node
	{
		float min[3]{};
		float max[3]{};
		int parent = -1;
		int child0 = -1;
		int child1 = -1;
		Drawable* obj = nullptr;
	};

	int alloc(Drawable* obj, const AABB& box);
	void release(int i);
	void setBox(Node& n, const AABB& box);
	AABB boxOf(const Node& n) const;
	void insertLeaf(int leaf);
	void removeLeaf(int leaf);
	void refit(int i);
	bool hit(const Node& n, const vec4 planes[6]) const;
	static float nearCenter(const Node& a, const Node& b);

	std::vector<Node> m_nodes;
	std::vector<int> m_free;
	std::vector<Drawable*> m_dirty;
	std::vector<int> m_stack;
	int m_root = -1;
};
