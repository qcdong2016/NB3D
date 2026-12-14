#pragma once
#include "Mesh.h"
#include <limits>

namespace StaticMeshArtifact
{
struct Vertex
{
	float position[3];
	float normal[3];
	float uv[2];
	float color[3];
};
static_assert(sizeof(Vertex) == 11 * sizeof(float));
constexpr uint32_t maxVertices = std::numeric_limits<uint32_t>::max() / sizeof(Vertex);

struct Geometry
{
	std::vector<Vertex> vertices;
	std::vector<SubMesh> subMeshes;
};

void write(const std::string& output, const Geometry& geometry);
SharedPtr<Mesh> load(SDL_GPUDevice* device, const std::string& path);
}
