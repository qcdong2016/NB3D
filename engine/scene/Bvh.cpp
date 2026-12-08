#include "Bvh.h"
#include "Component.h"
#include "Node.h"
#include <cmath>
#include <cstring>

namespace
{
bool sameBox(const float a[3], const float b[3])
{
	return fabsf(a[0] - b[0]) < 1e-3f && fabsf(a[1] - b[1]) < 1e-3f && fabsf(a[2] - b[2]) < 1e-3f;
}
}

void Bvh::setBox(Node& n, const AABB& box)
{
	n.min[0] = box.v[0][0];
	n.min[1] = box.v[0][1];
	n.min[2] = box.v[0][2];
	n.max[0] = box.v[1][0];
	n.max[1] = box.v[1][1];
	n.max[2] = box.v[1][2];
}

AABB Bvh::boxOf(const Node& n) const
{
	return AABB::from(Vector3(n.min[0], n.min[1], n.min[2]), Vector3(n.max[0], n.max[1], n.max[2]));
}

float Bvh::nearCenter(const Node& a, const Node& b)
{
	float dx = (a.min[0] + a.max[0]) - (b.min[0] + b.max[0]);
	float dy = (a.min[1] + a.max[1]) - (b.min[1] + b.max[1]);
	float dz = (a.min[2] + a.max[2]) - (b.min[2] + b.max[2]);
	return fabsf(dx) + fabsf(dy) + fabsf(dz);
}

int Bvh::alloc(Drawable* obj, const AABB& box)
{
	int i;
	if (m_free.empty())
	{
		i = (int)m_nodes.size();
		m_nodes.push_back({});
	}
	else
	{
		i = m_free.back();
		m_free.pop_back();
		m_nodes[(size_t)i] = {};
	}
	Node& n = m_nodes[(size_t)i];
	n.parent = n.child0 = n.child1 = -1;
	n.obj = obj;
	setBox(n, box);
	if (obj)
		obj->m_tree = this;
	return i;
}

void Bvh::release(int i)
{
	m_nodes[(size_t)i] = {};
	m_nodes[(size_t)i].parent = m_nodes[(size_t)i].child0 = m_nodes[(size_t)i].child1 = -1;
	m_free.push_back(i);
}

void Bvh::refit(int i)
{
	while (i >= 0)
	{
		Node& n = m_nodes[(size_t)i];
		if (n.child0 < 0)
			break;
		const Node& a = m_nodes[(size_t)n.child0];
		const Node& b = m_nodes[(size_t)n.child1];
		float mn[3], mx[3];
		for (int k = 0; k < 3; ++k)
		{
			mn[k] = a.min[k] < b.min[k] ? a.min[k] : b.min[k];
			mx[k] = a.max[k] > b.max[k] ? a.max[k] : b.max[k];
		}
		if (sameBox(n.min, mn) && sameBox(n.max, mx))
			break;
		memcpy(n.min, mn, sizeof(mn));
		memcpy(n.max, mx, sizeof(mx));
		i = n.parent;
	}
}

void Bvh::insertLeaf(int leaf)
{
	Node& L = m_nodes[(size_t)leaf];
	L.child0 = L.child1 = -1;
	if (m_root < 0)
	{
		m_root = leaf;
		L.parent = -1;
		return;
	}
	int cur = m_root;
	while (m_nodes[(size_t)cur].child0 >= 0)
	{
		Node& n = m_nodes[(size_t)cur];
		float da = nearCenter(L, m_nodes[(size_t)n.child0]);
		float db = nearCenter(L, m_nodes[(size_t)n.child1]);
		cur = da < db ? n.child0 : n.child1;
	}
	int prev = m_nodes[(size_t)cur].parent;
	AABB merged = boxOf(L);
	const Node& sib = m_nodes[(size_t)cur];
	for (int k = 0; k < 3; ++k)
	{
		if (sib.min[k] < merged.v[0][k])
			merged.v[0][k] = sib.min[k];
		if (sib.max[k] > merged.v[1][k])
			merged.v[1][k] = sib.max[k];
	}
	int mid = alloc(nullptr, merged);
	Node& M = m_nodes[(size_t)mid];
	M.parent = prev;
	M.child0 = cur;
	M.child1 = leaf;
	m_nodes[(size_t)cur].parent = mid;
	m_nodes[(size_t)leaf].parent = mid;
	if (prev >= 0)
	{
		Node& P = m_nodes[(size_t)prev];
		if (P.child0 == cur)
			P.child0 = mid;
		else
			P.child1 = mid;
		refit(prev);
	}
	else
		m_root = mid;
}

void Bvh::removeLeaf(int leaf)
{
	if (leaf == m_root)
	{
		m_root = -1;
		return;
	}
	int parent = m_nodes[(size_t)leaf].parent;
	Node& P = m_nodes[(size_t)parent];
	int sib = P.child0 == leaf ? P.child1 : P.child0;
	int gp = P.parent;
	m_nodes[(size_t)sib].parent = gp;
	if (gp >= 0)
	{
		Node& G = m_nodes[(size_t)gp];
		if (G.child0 == parent)
			G.child0 = sib;
		else
			G.child1 = sib;
	}
	else
		m_root = sib;
	release(parent);
	if (gp >= 0)
		refit(gp);
}

bool Bvh::hit(const Node& n, const vec4 planes[6]) const
{
	for (int i = 0; i < 6; ++i)
	{
		const float* p = planes[i];
		float dp = p[0] * (p[0] > 0.f ? n.max[0] : n.min[0]) + p[1] * (p[1] > 0.f ? n.max[1] : n.min[1]) + p[2] * (p[2] > 0.f ? n.max[2] : n.min[2]);
		if (dp < -p[3])
			return false;
	}
	return true;
}

void Bvh::insert(Drawable* d)
{
	if (!d || d->m_leaf >= 0)
		return;
	int leaf = alloc(d, d->worldBounds());
	d->m_leaf = leaf;
	insertLeaf(leaf);
}

void Bvh::remove(Drawable* d)
{
	if (!d || d->m_leaf < 0)
		return;
	if (d->m_dirty)
	{
		for (size_t i = 0; i < m_dirty.size(); ++i)
		{
			if (m_dirty[i] != d)
				continue;
			m_dirty[i] = m_dirty.back();
			m_dirty.pop_back();
			break;
		}
		d->m_dirty = false;
	}
	int leaf = d->m_leaf;
	d->m_leaf = -1;
	if (d->m_tree == this)
		d->m_tree = nullptr;
	removeLeaf(leaf);
	release(leaf);
}

void Bvh::touch(Drawable* d)
{
	if (!d || d->m_leaf < 0 || d->m_dirty)
		return;
	d->m_dirty = true;
	m_dirty.push_back(d);
}

void Bvh::sync()
{
	for (Drawable* d : m_dirty)
	{
		d->m_dirty = false;
		if (d->m_leaf < 0)
			continue;
		AABB box = d->worldBounds();
		Node& n = m_nodes[(size_t)d->m_leaf];
		float mn[3] = { box.v[0][0], box.v[0][1], box.v[0][2] };
		float mx[3] = { box.v[1][0], box.v[1][1], box.v[1][2] };
		if (sameBox(n.min, mn) && sameBox(n.max, mx))
			continue;
		int leaf = d->m_leaf;
		removeLeaf(leaf);
		setBox(m_nodes[(size_t)leaf], box);
		insertLeaf(leaf);
	}
	m_dirty.clear();
}

void Bvh::query(const vec4 planes[6], std::vector<Drawable*>& out)
{
	out.clear();
	if (m_root < 0)
		return;
	m_stack.clear();
	m_stack.push_back(m_root);
	while (!m_stack.empty())
	{
		int i = m_stack.back();
		m_stack.pop_back();
		const Node& n = m_nodes[(size_t)i];
		if (!hit(n, planes))
			continue;
		if (n.child0 < 0)
		{
			if (n.obj)
				out.push_back(n.obj);
			continue;
		}
		m_stack.push_back(n.child0);
		m_stack.push_back(n.child1);
	}
}

void Bvh::queryBox(const AABB& box, std::vector<Drawable*>& out)
{
	out.clear();
	if (m_root < 0 || !box.valid())
		return;
	m_stack.clear();
	m_stack.push_back(m_root);
	while (!m_stack.empty())
	{
		int i = m_stack.back();
		m_stack.pop_back();
		const Node& n = m_nodes[(size_t)i];
		bool hit = n.max[0] >= box.v[0][0] && n.min[0] <= box.v[1][0] && n.max[1] >= box.v[0][1] && n.min[1] <= box.v[1][1] && n.max[2] >= box.v[0][2] && n.min[2] <= box.v[1][2];
		if (!hit)
			continue;
		if (n.child0 < 0)
		{
			if (n.obj)
				out.push_back(n.obj);
			continue;
		}
		m_stack.push_back(n.child0);
		m_stack.push_back(n.child1);
	}
}
