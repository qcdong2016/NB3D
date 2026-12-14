#include "StaticMeshArtifact.h"
#include <algorithm>
#include <fstream>
#include <numeric>
#include <stdexcept>

namespace
{
using namespace StaticMeshArtifact;
constexpr char magic[] = "VIBMESH2";
static_assert(sizeof(SubMesh) == 2 * sizeof(uint32_t));

SharedPtr<Mesh> upload(SDL_GPUDevice* device, Geometry geometry)
{
	const auto& vertices = geometry.vertices;
	MeshVertexBufferLayout layout;
	layout.add(VertexAttr::Position);
	layout.add(VertexAttr::Normal);
	layout.add(VertexAttr::Uv0);
	layout.add(VertexAttr::Color);
	const auto count = static_cast<uint32_t>(vertices.size());
	std::vector<uint32_t> indices(count);
	std::iota(indices.begin(), indices.end(), 0u);
	auto mesh = Mesh::create(device, layout, vertices.data(), count * sizeof(Vertex), indices.data(), count * sizeof(uint32_t));
	if (!mesh) return nullptr;

	mesh->subMeshes = std::move(geometry.subMeshes);

	AABB bounds;
	for (const auto& vertex : vertices)
		bounds.include({vertex.position[0], vertex.position[1], vertex.position[2]});
	mesh->setBounds(bounds);
	return mesh;
}

}

void StaticMeshArtifact::write(const std::string& output, const Geometry& geometry)
{
	const auto count = uint32_t(geometry.vertices.size());
	const auto slots = uint32_t(geometry.subMeshes.size());
	std::ofstream file(output, std::ios::binary);
	file.write(magic, sizeof(magic));
	file.write(reinterpret_cast<const char*>(&count), sizeof(count));
	file.write(reinterpret_cast<const char*>(&slots), sizeof(slots));
	file.write(reinterpret_cast<const char*>(geometry.subMeshes.data()), slots * sizeof(SubMesh));
	file.write(reinterpret_cast<const char*>(geometry.vertices.data()), count * sizeof(Vertex));
	file.close();
	if (!file) throw std::runtime_error("Could not write mesh artifact");
}

SharedPtr<Mesh> StaticMeshArtifact::load(SDL_GPUDevice* device, const std::string& path)
{
	if (!device) return nullptr;
	std::ifstream file(path, std::ios::binary | std::ios::ate);
	const auto length = file.tellg();
	file.seekg(0);
	char tag[sizeof(magic)];
	uint32_t count, slots;
	if (!file.read(tag, sizeof(tag)) || !std::equal(std::begin(tag), std::end(tag), std::begin(magic)) ||
		!file.read(reinterpret_cast<char*>(&count), sizeof(count)) || count == 0 || count % 3 || count > maxVertices ||
		!file.read(reinterpret_cast<char*>(&slots), sizeof(slots)) || slots == 0 || slots > count / 3 ||
		length != std::streamoff(sizeof(tag) + sizeof(count) + sizeof(slots) + size_t(slots) * sizeof(SubMesh) + size_t(count) * sizeof(Vertex)))
		return nullptr;
	Geometry geometry;
	geometry.subMeshes.resize(slots);
	if (!file.read(reinterpret_cast<char*>(geometry.subMeshes.data()), slots * sizeof(SubMesh))) return nullptr;
	uint32_t end = 0;
	for (const auto& subMesh : geometry.subMeshes)
	{
		if (subMesh.first != end || !subMesh.count || subMesh.count % 3 || subMesh.count > count - end)
			return nullptr;
		end += subMesh.count;
	}
	if (end != count) return nullptr;
	geometry.vertices.resize(count);
	if (!file.read(reinterpret_cast<char*>(geometry.vertices.data()), count * sizeof(Vertex))) return nullptr;
	return upload(device, std::move(geometry));
}
