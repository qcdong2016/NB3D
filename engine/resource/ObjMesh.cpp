#include "ObjMesh.h"
#include "Texture2D.h"
#include <SDL3/SDL_gpu.h>
#include <tiny_obj_loader.h>
#include <algorithm>
#include <cmath>
#include <fstream>
#include <limits>
#include <numeric>
#include <stdexcept>

namespace {

struct Vertex
{
	float position[3];
	float normal[3];
	float uv[2];
	float color[3];
};
static_assert(sizeof(Vertex) == 11 * sizeof(float));

constexpr char magic[] = "VIBMESH1";
constexpr uint32_t maxVertices = std::numeric_limits<uint32_t>::max() / sizeof(Vertex);

bool validIndex(int index, size_t size, size_t stride)
{
	return index >= 0 && static_cast<size_t>(index) < size / stride;
}

Vector3 readVector(const std::vector<tinyobj::real_t>& data, int index)
{
	const size_t offset = static_cast<size_t>(index) * 3;
	return {data[offset], data[offset + 1], data[offset + 2]};
}

void put(float (&data)[3], const Vector3& value)
{
	data[0] = value.x;
	data[1] = value.y;
	data[2] = value.z;
}

Vector3 normalized(const Vector3& value, const Vector3& fallback)
{
	const auto length = std::hypot(value.x, value.y, value.z);
	if (!(length > 0) || !std::isfinite(length)) return fallback;
	return {value.x / length, value.y / length, value.z / length};
}

bool finite(const Vector3& value)
{
	return std::isfinite(value.x) && std::isfinite(value.y) && std::isfinite(value.z);
}

std::vector<Vertex> parse(const std::string& path)
{
	std::ifstream input(path);
	if (!input) throw std::runtime_error("Could not open OBJ file");

	tinyobj::attrib_t attributes;
	std::vector<tinyobj::shape_t> shapes;
	std::vector<tinyobj::material_t> materials;
	std::string warning, error;
	if (!tinyobj::LoadObj(&attributes, &shapes, &materials, &warning, &error, &input))
		throw std::runtime_error(error.empty() ? "Could not parse OBJ file" : error);

	std::vector<Vertex> vertices;
	for (const auto& shape : shapes)
	{
		const auto& mesh = shape.mesh;
		for (size_t offset = 0, face = 0; face < mesh.num_face_vertices.size(); ++face)
		{
			const auto count = mesh.num_face_vertices[face];
			if (count != 3 || offset + count > mesh.indices.size())
				throw std::runtime_error("OBJ triangulation failed");
			const auto* corners = mesh.indices.data() + offset;
			offset += count;
			Vector3 points[3];
			for (size_t i = 0; i < 3; ++i)
			{
				const auto index = corners[i].vertex_index;
				if (!validIndex(index, attributes.vertices.size(), 3))
					throw std::runtime_error("OBJ face contains an invalid vertex index");
				points[i] = readVector(attributes.vertices, index);
				if (!finite(points[i])) throw std::runtime_error("OBJ contains a non-finite position");
			}
			const Vector3 a(points[1].x - points[0].x, points[1].y - points[0].y, points[1].z - points[0].z);
			const Vector3 b(points[2].x - points[0].x, points[2].y - points[0].y, points[2].z - points[0].z);
			const Vector3 cross(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
			const auto normal = normalized(cross, Vector3(0, 0, 0));
			if (normal.x == 0 && normal.y == 0 && normal.z == 0) continue;
			if (vertices.size() > maxVertices - 3) throw std::runtime_error("OBJ exceeds the vertex buffer size limit");

			for (size_t i = 0; i < 3; ++i)
			{
				const auto& corner = corners[i];
				Vertex vertex{};
				put(vertex.position, points[i]);
				put(vertex.normal, validIndex(corner.normal_index, attributes.normals.size(), 3)
					? normalized(readVector(attributes.normals, corner.normal_index), normal) : normal);
				put(vertex.color, validIndex(corner.vertex_index, attributes.colors.size(), 3)
					? readVector(attributes.colors, corner.vertex_index) : Vector3(1, 1, 1));
				if (validIndex(corner.texcoord_index, attributes.texcoords.size(), 2))
				{
					const auto uv = static_cast<size_t>(corner.texcoord_index) * 2;
					vertex.uv[0] = attributes.texcoords[uv];
					vertex.uv[1] = attributes.texcoords[uv + 1];
				}
				vertices.push_back(vertex);
			}
		}
	}
	if (vertices.empty()) throw std::runtime_error("OBJ contains no renderable triangles");
	return vertices;
}

SharedPtr<Mesh> upload(SDL_GPUDevice* device, const std::vector<Vertex>& vertices)
{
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

	const uint8_t white[] = {255, 255, 255, 255};
	auto material = makeShared<Material>();
	material->map = Texture2D::uploadRGBA(device, white, 1, 1);
	material->sampler = GpuSampler::linearRepeat(device);
	if (!material->map || !material->sampler) return nullptr;
	mesh->materials.push_back(material);
	mesh->primitives.push_back({0, count, 0});

	AABB bounds;
	for (const auto& vertex : vertices)
		bounds.include({vertex.position[0], vertex.position[1], vertex.position[2]});
	mesh->setBounds(bounds);
	return mesh;
}

}

std::vector<double> ObjMesh::import(const std::string& source, const std::string& output)
{
	const auto vertices = parse(source);
	const auto count = static_cast<uint32_t>(vertices.size());
	std::ofstream file(output, std::ios::binary);
	file.write(magic, sizeof(magic));
	file.write(reinterpret_cast<const char*>(&count), sizeof(count));
	file.write(reinterpret_cast<const char*>(vertices.data()), count * sizeof(Vertex));
	file.close();
	if (!file) throw std::runtime_error("Could not write imported mesh");
	return {double(count), double(count / 3)};
}

SharedPtr<Mesh> ObjMesh::loadSource(SDL_GPUDevice* device, const std::string& path)
{
	if (!device) return nullptr;
	try { return upload(device, parse(path)); }
	catch (const std::runtime_error&) { return nullptr; }
}

SharedPtr<Mesh> ObjMesh::loadArtifact(SDL_GPUDevice* device, const std::string& path)
{
	if (!device) return nullptr;
	std::ifstream file(path, std::ios::binary | std::ios::ate);
	const auto length = file.tellg();
	file.seekg(0);
	char tag[sizeof(magic)];
	uint32_t count;
	if (!file.read(tag, sizeof(tag)) || !std::equal(std::begin(tag), std::end(tag), std::begin(magic)) ||
		!file.read(reinterpret_cast<char*>(&count), sizeof(count)) || count == 0 || count % 3 || count > maxVertices ||
		length != std::streamoff(sizeof(tag) + sizeof(count) + size_t(count) * sizeof(Vertex)))
		return nullptr;
	std::vector<Vertex> vertices(count);
	if (!file.read(reinterpret_cast<char*>(vertices.data()), count * sizeof(Vertex))) return nullptr;
	return upload(device, vertices);
}
