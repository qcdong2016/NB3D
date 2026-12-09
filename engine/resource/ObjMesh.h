#pragma once

#include "Mesh.h"

namespace ObjMesh {

SharedPtr<Mesh> loadSource(SDL_GPUDevice* device, const std::string& path);
SharedPtr<Mesh> loadArtifact(SDL_GPUDevice* device, const std::string& path);
std::vector<double> import(const std::string& source, const std::string& output);

}
