#include "Mesh.h"
#include "StaticMeshArtifact.h"
#include "GpuObjects.h"
#include "ResourceCache.h"
#include <SDL3/SDL_gpu.h>
#include <algorithm>
#include <array>
#include <cctype>
#include <cmath>
#include <numbers>
#include <filesystem>
#include <cstring>
#include <utility>

static void refreshStride(MeshVertexBufferLayout& layout)
{
	layout.stride = 0;
	for (uint32_t i = 0; i < (uint32_t)VertexAttr::Count; ++i)
		if (layout.mask & (1u << i))
			layout.stride += kVertexAttr[i].size;
}

void MeshVertexBufferLayout::add(VertexAttr attr)
{
	uint32_t i = (uint32_t)attr;
	if (i >= (uint32_t)VertexAttr::Count)
		return;
	mask |= 1u << i;
	refreshStride(*this);
}

uint32_t MeshVertexBufferLayout::offset(VertexAttr attr) const
{
	uint32_t off = 0;
	uint32_t n = (uint32_t)attr;
	for (uint32_t i = 0; i < n && i < (uint32_t)VertexAttr::Count; ++i)
		if (mask & (1u << i))
			off += kVertexAttr[i].size;
	return off;
}

bool MeshVertexBufferLayout::write(const VertexBind* desc, uint32_t n, SDL_GPUVertexAttribute* out) const
{
	for (uint32_t i = 0; i < n; ++i)
	{
		uint32_t a = (uint32_t)desc[i].attr;
		if (a >= (uint32_t)VertexAttr::Count || (mask & (1u << a)) == 0)
			return false;
		out[i].location = desc[i].location;
		out[i].buffer_slot = 0;
		out[i].format = (SDL_GPUVertexElementFormat)kVertexAttr[a].format;
		out[i].offset = offset(desc[i].attr);
	}
	return true;
}

bool Mesh::load(const std::string& path)
{
	auto extension = std::filesystem::path(path).extension().string();
	std::transform(extension.begin(), extension.end(), extension.begin(), [](unsigned char c) { return std::tolower(c); });
	if (extension != ".vmesh")
		return false;
	auto made = StaticMeshArtifact::load(ResourceCache::get().device(), path);
	if (!made)
		return false;
	subMeshes = std::move(made->subMeshes);
	vb = std::move(made->vb);
	ib = std::move(made->ib);
	m_layout = made->m_layout;
	m_box = made->m_box;
	m_jointCount = made->m_jointCount;
	path_ = path;
	return true;
}

SharedPtr<Mesh> Mesh::loadImported(std::string source, std::string artifact)
{
	auto mesh = ResourceCache::get().load<Mesh>(artifact);
	if (mesh) mesh->path_ = std::move(source);
	return mesh;
}

// Unit UV sphere with radial normals and a split seam on the +Z meridian.
SharedPtr<Mesh> Mesh::createSphere()
{
	auto* device = ResourceCache::get().device();
	if (!device) return nullptr;

	constexpr uint32_t slices = 96, stacks = 48, stride = slices + 1;
	constexpr uint32_t count = stride * (stacks + 1);
	constexpr float pi = std::numbers::pi_v<float>;
	std::vector<std::array<float, 3>> positions(count), colors(count, {1.f, 1.f, 1.f});
	std::vector<std::array<float, 2>> uv(count);
	MeshBuilder builder;
	builder.indices.reserve(6 * slices * (stacks - 1));
	for (uint32_t row = 0; row <= stacks; ++row)
	{
		const float v = float(row) / stacks;
		const float radius = row == 0 || row == stacks ? 0.f : std::sin(pi * v);
		const float y = std::cos(pi * v);
		for (uint32_t col = 0; col <= slices; ++col)
		{
			const float u = float(col) / slices;
			const float angle = col == slices ? 0.f : 2.f * pi * u;
			const uint32_t a = row * stride + col, b = a + stride;
			positions[a] = {-radius * std::sin(angle), y, radius * std::cos(angle)};
			uv[a] = {u, v};
			if (row == stacks || col == slices) continue;
			if (row > 0) builder.indices.insert(builder.indices.end(), {a, a + 1, b});
			if (row + 1 < stacks) builder.indices.insert(builder.indices.end(), {a + 1, b + 1, b});
		}
	}
	builder.insertAttribute(VertexAttr::Position, positions.data(), count);
	builder.insertAttribute(VertexAttr::Normal, positions.data(), count);
	builder.insertAttribute(VertexAttr::Uv0, uv.data(), count);
	builder.insertAttribute(VertexAttr::Color, colors.data(), count);
	builder.subMeshes.push_back({0, uint32_t(builder.indices.size())});
	auto mesh = builder.build(device);
	if (mesh) mesh->setBounds(AABB::from({-1.f, -1.f, -1.f}, {1.f, 1.f, 1.f}));
	return mesh;
}

bool Mesh::skinned() const
{
	return m_layout.has(VertexAttr::JointWeight) || m_layout.has(VertexAttr::JointIndex);
}

AABB Mesh::bounds() const
{
	return m_box.valid() ? m_box : AABB();
}

uint32_t MeshBuilder::vertexCount() const
{
	return m_slot[(uint32_t)VertexAttr::Position].count;
}

void MeshBuilder::insertAttribute(VertexAttr attr, const void* data, uint32_t count)
{
	uint32_t i = (uint32_t)attr;
	if (i >= (uint32_t)VertexAttr::Count || !kVertexAttr[i].size)
		return;
	Slot& s = m_slot[i];
	s.count = count;
	s.data.assign((size_t)count * kVertexAttr[i].size, 0);
	if (count && data)
		memcpy(s.data.data(), data, s.data.size());
}

SharedPtr<Mesh> MeshBuilder::build(SDL_GPUDevice* device)
{
	uint32_t n = vertexCount();
	if (!device || !n || indices.empty() || subMeshes.empty())
		return nullptr;
	MeshVertexBufferLayout layout;
	for (uint32_t i = 0; i < (uint32_t)VertexAttr::Count; ++i)
		if (m_slot[i].count)
			layout.add((VertexAttr)i);
	if (!layout.stride)
		return nullptr;
	std::vector<uint8_t> verts((size_t)n * layout.stride, 0);
	uint32_t offset = 0;
	for (uint32_t i = 0; i < (uint32_t)VertexAttr::Count; ++i)
	{
		if (!m_slot[i].count)
			continue;
		uint32_t size = kVertexAttr[i].size;
		uint32_t c = m_slot[i].count < n ? m_slot[i].count : n;
		for (uint32_t v = 0; v < c; ++v)
			memcpy(verts.data() + (size_t)v * layout.stride + offset, m_slot[i].data.data() + (size_t)v * size, size);
		offset += size;
	}
	auto mesh = makeShared<Mesh>();
	mesh->m_layout = layout;
	mesh->subMeshes = std::move(subMeshes);
	mesh->vb = GpuBuffer::upload(device, verts.data(), (uint32_t)verts.size(), SDL_GPU_BUFFERUSAGE_VERTEX);
	mesh->ib = GpuBuffer::upload(device, indices.data(), (uint32_t)(indices.size() * sizeof(uint32_t)), SDL_GPU_BUFFERUSAGE_INDEX);
	if (!mesh->vb || !mesh->ib)
		return nullptr;
	return mesh;
}

SharedPtr<Mesh> Mesh::create(SDL_GPUDevice* device, const MeshVertexBufferLayout& layout, const void* vb, uint32_t vbBytes, const void* ib, uint32_t ibBytes)
{
	if (!device || !layout.stride || !vb || !vbBytes || !ib || !ibBytes)
		return nullptr;
	auto mesh = makeShared<Mesh>();
	mesh->m_layout = layout;
	mesh->vb = GpuBuffer::upload(device, vb, vbBytes, SDL_GPU_BUFFERUSAGE_VERTEX);
	mesh->ib = GpuBuffer::upload(device, ib, ibBytes, SDL_GPU_BUFFERUSAGE_INDEX);
	if (!mesh->vb || !mesh->ib)
		return nullptr;
	return mesh;
}
