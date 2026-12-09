#include "Mesh.h"
#include "ObjMesh.h"
#include "GpuObjects.h"
#include "Texture2D.h"
#include "ResourceCache.h"
#include <SDL3/SDL_gpu.h>
#include <algorithm>
#include <cctype>
#include <filesystem>
#include <cmath>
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

namespace {

struct PrimitiveGeometry
{
	MeshBuilder builder;
	std::vector<Vector3> points, normals, colors;
	std::vector<Vector2> uv;

	void vertex(const Vector3& point, const Vector3& normal, const Vector2& texcoord)
	{
		points.push_back(point);
		normals.push_back(normal);
		uv.push_back(texcoord);
		colors.emplace_back(1.f, 1.f, 1.f);
	}

	void quad(const Vector3& normal, const Vector3& u, const Vector3& v)
	{
		const uint32_t first = (uint32_t)points.size();
		for (const Vector2& corner : {Vector2(0, 0), Vector2(1, 0), Vector2(1, 1), Vector2(0, 1)})
			vertex(Vector3(
				normal.x * 0.5f + (corner.x - 0.5f) * u.x + (corner.y - 0.5f) * v.x,
				normal.y * 0.5f + (corner.x - 0.5f) * u.y + (corner.y - 0.5f) * v.y,
				normal.z * 0.5f + (corner.x - 0.5f) * u.z + (corner.y - 0.5f) * v.z), normal, corner);
		builder.indices.insert(builder.indices.end(), {first, first + 1, first + 2, first, first + 2, first + 3});
	}

	void sphere()
	{
		constexpr uint32_t rings = 16, sectors = 24, stride = sectors + 1;
		constexpr float pi = 3.14159265359f;
		for (uint32_t ring = 0; ring <= rings; ++ring)
		{
			const float v = float(ring) / rings;
			const float radius = std::sin(v * pi);
			for (uint32_t sector = 0; sector <= sectors; ++sector)
			{
				const float u = float(sector) / sectors;
				const float angle = u * 2.f * pi;
				const Vector3 n(radius * std::cos(angle), std::cos(v * pi), radius * std::sin(angle));
				vertex(Vector3(n.x * 0.5f, n.y * 0.5f, n.z * 0.5f), n, Vector2(u, v));
				if (ring == rings || sector == sectors) continue;
				const uint32_t i = ring * stride + sector;
				if (ring != 0) builder.indices.insert(builder.indices.end(), {i, i + 1, i + stride});
				if (ring + 1 != rings) builder.indices.insert(builder.indices.end(), {i + 1, i + stride + 1, i + stride});
			}
		}
	}
};

SharedPtr<Mesh> loadPrimitive(SDL_GPUDevice* device, const std::string& name)
{
	if (!device) return nullptr;
	PrimitiveGeometry geometry;
	if (name == "cube")
	{
		geometry.quad({1, 0, 0}, {0, 0, -1}, {0, 1, 0});
		geometry.quad({-1, 0, 0}, {0, 0, 1}, {0, 1, 0});
		geometry.quad({0, 1, 0}, {1, 0, 0}, {0, 0, -1});
		geometry.quad({0, -1, 0}, {1, 0, 0}, {0, 0, 1});
		geometry.quad({0, 0, 1}, {1, 0, 0}, {0, 1, 0});
		geometry.quad({0, 0, -1}, {-1, 0, 0}, {0, 1, 0});
	}
	else if (name == "plane")
	{
		geometry.quad({0, 1, 0}, {1, 0, 0}, {0, 0, -1});
		for (auto& point : geometry.points) point.y = 0.f;
	}
	else if (name == "sphere")
		geometry.sphere();
	else
		return nullptr;

	const uint8_t white[] = {255, 255, 255, 255};
	auto material = makeShared<Material>();
	material->map = Texture2D::uploadRGBA(device, white, 1, 1);
	material->sampler = GpuSampler::linearRepeat(device);
	material->doubleSided = name == "plane";
	if (!material->map || !material->sampler) return nullptr;

	auto& builder = geometry.builder;
	const auto count = (uint32_t)geometry.points.size();
	builder.insertAttribute(VertexAttr::Position, geometry.points.data(), count);
	builder.insertAttribute(VertexAttr::Normal, geometry.normals.data(), count);
	builder.insertAttribute(VertexAttr::Uv0, geometry.uv.data(), count);
	builder.insertAttribute(VertexAttr::Color, geometry.colors.data(), count);
	builder.primitives.push_back({0, (uint32_t)builder.indices.size(), 0});
	builder.materials.push_back(material);
	auto mesh = builder.build(device);
	if (mesh)
		mesh->setBounds(AABB::from(Vector3(-0.5f, name == "plane" ? 0.f : -0.5f, -0.5f),
			Vector3(0.5f, name == "plane" ? 0.f : 0.5f, 0.5f)));
	return mesh;
}


}

bool Mesh::load(const std::string& path)
{
	auto* device = ResourceCache::get().device();
	auto extension = std::filesystem::path(path).extension().string();
	std::transform(extension.begin(), extension.end(), extension.begin(), [](unsigned char c) { return std::tolower(c); });
	SharedPtr<Mesh> made;
	if (path.starts_with("builtin:")) made = loadPrimitive(device, path.substr(8));
	else if (extension == ".obj") made = ObjMesh::loadSource(device, path);
	else if (extension == ".vmesh") made = ObjMesh::loadArtifact(device, path);
	if (!made)
		return false;
	primitives = std::move(made->primitives);
	materials = std::move(made->materials);
	vb = std::move(made->vb);
	ib = std::move(made->ib);
	m_layout = made->m_layout;
	m_box = made->m_box;
	m_binds = std::move(made->m_binds);
	path_ = path;
	return true;
}

std::vector<double> Mesh::importObj(std::string source, std::string output)
{
	return ObjMesh::import(source, output);
}

SharedPtr<Mesh> Mesh::loadImported(std::string source, std::string artifact)
{
	auto mesh = ResourceCache::get().load<Mesh>(artifact);
	if (mesh) mesh->path_ = std::move(source);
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
	if (!device || !n || indices.empty() || primitives.empty())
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
	mesh->primitives = std::move(primitives);
	mesh->materials = std::move(materials);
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
