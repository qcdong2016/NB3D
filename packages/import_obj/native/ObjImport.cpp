#include "ObjImport.h"
#include "StaticMeshArtifact.h"
#include <tiny_obj_loader.h>
#include <algorithm>
#include <cmath>
#include <fstream>
#include <limits>
#include <stdexcept>
#include <sstream>
#include <string_view>
#include <unordered_map>
#include <unordered_set>

namespace {

using namespace StaticMeshArtifact;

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

Geometry parse(const std::string& path)
{
	std::ifstream input(path);
	if (!input) throw std::runtime_error("Could not open OBJ file");

	// Supply only symbolic material names to the OBJ triangulator. Mesh caching
	// depends on the OBJ bytes, and external MTL shading stays outside the mesh.
	std::stringstream geometry, names;
	geometry << "mtllib slots.mtl\n";
	std::unordered_set<std::string> seen;
	for (std::string line; std::getline(input, line);)
	{
		const auto first = line.find_first_not_of(" \t");
		if (first != std::string::npos)
		{
			const auto last = line.find_first_of(" \t\r", first);
			const auto tag = std::string_view(line).substr(first, last == std::string::npos ? last : last - first);
			if (tag == "mtllib") continue;
			if (tag == "usemtl" && last != std::string::npos)
			{
				const auto start = line.find_first_not_of(" \t", last);
				if (start != std::string::npos)
				{
					const auto end = line.find_first_of(" \t\r", start);
					auto name = line.substr(start, end == std::string::npos ? end : end - start);
					if (!name.empty() && seen.insert(name).second) names << "newmtl " << name << '\n';
				}
			}
		}
		geometry << line << '\n';
	}

	tinyobj::attrib_t attributes;
	std::vector<tinyobj::shape_t> shapes;
	std::vector<tinyobj::material_t> materials;
	tinyobj::MaterialStreamReader reader(names);
	std::string warning, error;
	if (!tinyobj::LoadObj(&attributes, &shapes, &materials, &warning, &error, &geometry, &reader))
		throw std::runtime_error(error.empty() ? "Could not parse OBJ file" : error);

	std::unordered_map<int, size_t> slots;
	std::vector<std::vector<Vertex>> groups;
	uint32_t total = 0;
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
			if (total > maxVertices - 3) throw std::runtime_error("OBJ exceeds the vertex buffer size limit");

			total += 3;
			const int material = face < mesh.material_ids.size() ? mesh.material_ids[face] : -1;
			auto [slot, inserted] = slots.try_emplace(material, groups.size());
			if (inserted) groups.emplace_back();
			auto& vertices = groups[slot->second];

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
	if (!total) throw std::runtime_error("OBJ contains no renderable triangles");
	Geometry result;
	result.vertices.reserve(total);
	for (const auto& group : groups)
	{
		result.subMeshes.push_back({uint32_t(result.vertices.size()), uint32_t(group.size())});
		result.vertices.insert(result.vertices.end(), group.begin(), group.end());
	}
	return result;
}

}

std::vector<double> ObjImport::cook(std::string source, std::string output)
{
	const auto geometry = parse(source);
	const auto count = uint32_t(geometry.vertices.size());
	const auto slots = uint32_t(geometry.subMeshes.size());
	write(output, geometry);
	return {double(count), double(count / 3), double(slots)};
}

void import_obj_init(class App&) {}
