#pragma once
#include "GpuObjects.h"
#include "math_types.hpp"
#include <vector>

class Scene;
class Camera;
struct RenderView;

struct LocalLight
{
	Vector4 position, color, direction, cone;
	uint32_t mask, pad[3];
};
static_assert(sizeof(LocalLight) == 80);

class ClusterBuilder
{
public:
	bool build(const Scene& scene, RenderView& view, const Camera& camera, SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd);
	bool allocate(SDL_GPUDevice* device);
	void bind(SDL_GPURenderPass* pass) const;

private:
	struct Storage
	{
		SharedPtr<GpuBuffer> buffer;
		SharedPtr<GpuTransferBuffer> transfer;
		bool reserve(SDL_GPUDevice* device, size_t bytes);
		bool upload(SDL_GPUCopyPass* pass, const void* data, size_t bytes);
	};
	Storage lights_, grid_;
	struct Bounds
	{
		int x0, x1, y0, y1, z0, z1;
		bool operator==(const Bounds&) const = default;
	};
	bool buildGrid(int nx, int ny, int slices);
	int uploadedX_ = 0, uploadedY_ = 0;
	std::vector<Bounds> uploadedBounds_;
	std::vector<LocalLight> uploadedLights_;
	std::vector<Bounds> bounds_;
	std::vector<LocalLight> lights;
	std::vector<uint32_t> grid;
};
