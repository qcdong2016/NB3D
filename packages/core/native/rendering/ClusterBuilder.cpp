#include "Renderer.h"
#include "Scene.h"
#include "Camera.h"
#include "RenderStats.h"
#include <algorithm>
#include <cmath>
#include <cstring>
#include <tracy/Tracy.hpp>

bool ClusterBuilder::Storage::reserve(SDL_GPUDevice* device, size_t bytes)
{
	if (bytes > UINT32_MAX) return false;
	if (buffer && buffer->Device() == device && buffer->Size() >= bytes) return true;
	const auto capacity = uint32_t(std::min<size_t>(UINT32_MAX, std::max<size_t>(256, bytes + bytes / 2)));
	auto gpu = GpuBuffer::create(device, capacity, SDL_GPU_BUFFERUSAGE_GRAPHICS_STORAGE_READ);
	auto staging = GpuTransferBuffer::create(device, capacity);
	if (!gpu || !staging) return false;
	buffer = std::move(gpu);
	transfer = std::move(staging);
	return true;
}

bool ClusterBuilder::Storage::upload(SDL_GPUCopyPass* pass, const void* data, size_t bytes)
{
	void* mapped = transfer->map(true);
	if (!mapped) return false;
	memcpy(mapped, data, bytes);
	transfer->unmap();
	const SDL_GPUTransferBufferLocation src{transfer->handle(), 0};
	const SDL_GPUBufferRegion dst{buffer->handle(), 0, uint32_t(bytes)};
	SDL_UploadToGPUBuffer(pass, &src, &dst, true);
	RenderStats::recording.lightBytes += bytes;
	return true;
}

bool ClusterBuilder::allocate(SDL_GPUDevice* device)
{
	if (lights_.buffer && lights_.buffer->Device() != device)
	{
		uploadedLights_.clear();
		uploadedBounds_.clear();
	}
	return lights_.reserve(device, sizeof(LocalLight)) && grid_.reserve(device, sizeof(uint32_t));
}

void ClusterBuilder::bind(SDL_GPURenderPass* pass) const
{
	SDL_GPUBuffer* buffers[]{lights_.buffer->handle(), grid_.buffer->handle()};
	SDL_BindGPUFragmentStorageBuffers(pass, 0, buffers, 2);
}

bool ClusterBuilder::build(const Scene& scene, RenderView& view, const Camera& camera,
	SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd)
{
	ZoneScopedN("Forward+ light clusters");
	const auto& settings = *scene.renderSettings();
	auto& data = view.data;
	auto radiance = [](Color c, float intensity, float type) {
		c = linearColor(c);
		return Vector4(c.r * intensity, c.g * intensity, c.b * intensity, type);
	};
	data.ambient = radiance(settings.ambientLight, settings.ambientIntensity, 0);
	if (view.sky)
	{
		data.zenith = linearColor(view.sky->zenith);
		data.horizon = linearColor(view.sky->horizon);
		data.ground = linearColor(view.sky->ground);
		const float angle = view.sky->rotation * 0.01745329252f;
		auto* map = view.sky->getPanorama();
		data.panorama = {std::cos(angle), std::sin(angle), map && map->handle() ? 1.f : 0.f,
			map && map->height() ? 0.5f / map->height() : 0.f};
	}
	else data.zenith = data.horizon = data.ground = linearColor(settings.ambientLight);
	const auto& shadows = view.buffers.shadows;
	int count = 0;
	for (auto* sun : scene.Directionals())
	{
		if (!view.includes(sun->getNode()) || sun->illuminance <= 0 || !sun->cullingMask) continue;
		data.sunMasks[count] = uint32_t(sun->cullingMask);
		data.sun[count] = {{sun->direction(), float(shadows.slot(sun))}, radiance(sun->color, sun->illuminance, 0)};
		if (++count == MaxDirectionalLights) break;
	}
	if (scene.Directionals().empty() && scene.Points().empty() && scene.Spots().empty())
	{
		data.sunMasks[0] = ~0u;
		data.sun[0] = {{0.57735027f, -0.57735027f, -0.57735027f, -1}, {0.7f, 0.7f, 0.7f, 0}};
	}

	constexpr int tile = 64, slices = 24;
	const int width = camera.width(), height = camera.height();
	const int nx = (width + tile - 1) / tile, ny = (height + tile - 1) / tile;
	const float nearZ = std::max(camera.nearClip, 1e-5f), farZ = std::max(camera.farClip, nearZ * 1.001f);
	const float scale = slices / std::log2(farZ / nearZ), offset = -std::log2(nearZ) * scale;
	auto slice = [&](float z) { return std::clamp(int(std::log2(std::max(z, nearZ)) * scale + offset), 0, slices - 1); };
	const Matrix v = camera.view(), p = camera.proj(float(width) / height);
	lights.clear();
	bounds_.clear();
	auto collect = [&](auto* light) {
		if (!view.includes(light->getNode()) || !light->cullingMask || light->intensity <= 0 || light->range <= 0 ||
			!view.sees(light->worldBounds())) return;
		const Vector3 position = light->position(), center = v.transformPoint(position);
		const float r = light->range;
		if (center.z + r < nearZ || center.z - r > farZ) return;
		// Project a near-clipped bounding box. Both depth endpoints matter when the box straddles an axis.
		const float z0 = std::max(nearZ, center.z - r), z1 = std::min(farZ, center.z + r);
		auto tileAt = [&](float edge, float focal, int size, int n, bool upper) {
			float slope = upper ? std::max(edge / z0, edge / z1) : std::min(edge / z0, edge / z1);
			float uv = std::clamp(0.5f + 0.5f * focal * slope + (upper ? 1.f : -1.f) / size, 0.f, 1.f);
			return std::min(n - 1, int(uv * size) / tile);
		};
		bounds_.push_back({tileAt(center.x - r, p._11, width, nx, false), tileAt(center.x + r, p._11, width, nx, true),
			tileAt(-center.y - r, p._22, height, ny, false), tileAt(-center.y + r, p._22, height, ny, true),
			slice(z0), slice(z1)});
		LocalLight record{};
		record.position = {position, r};
		record.color = radiance(light->color, light->intensity, 1);
		record.mask = uint32_t(light->cullingMask);
		record.cone = {0, 0, std::max(0.01f, light->radius), light->inverseSquaredFalloff ? 1.f : 0.f};
		if constexpr (std::is_same_v<decltype(light), SpotLight*>)
		{
			record.color.w = 2;
			record.direction = {light->direction(), 0};
			const float outer = std::clamp(light->outerAngle, 0.001f, 1.569f);
			record.cone.x = std::cos(std::clamp(light->innerAngle, 0.f, outer));
			record.cone.y = std::cos(outer);
		}
		record.direction.w = float(shadows.slot(light));
		lights.push_back(record);
	};
	for (auto* light : scene.Points()) collect(light);
	for (auto* light : scene.Spots()) collect(light);
	if (lights.empty()) return true;

	// A moving light may change radiance or position without crossing any cluster boundary.
	const bool rebuild = uploadedX_ != nx || uploadedY_ != ny || bounds_ != uploadedBounds_;
	const size_t ls = lights.size() * sizeof(LocalLight);
	const bool update = lights.size() != uploadedLights_.size() || memcmp(lights.data(), uploadedLights_.data(), ls) != 0;
	if (rebuild)
	{
		uploadedBounds_.clear();
		if (!buildGrid(nx, ny, slices)) return false;
	}
	data.grid = {float(nx), float(ny), float(slices), 1.f / tile};
	data.slices = {scale, offset, nearZ, farZ};
	RenderStats::recording.localLights += lights.size();
	RenderStats::recording.clusterReferences += grid.size() - size_t(nx) * ny * slices - 1;
	if (!update && !rebuild) return true;
	const size_t gs = grid.size() * sizeof(uint32_t);
	if (update) uploadedLights_.clear();
	if (!lights_.reserve(device, ls) || !grid_.reserve(device, gs)) return false;
	auto* copy = SDL_BeginGPUCopyPass(cmd);
	if (!copy) return false;
	const bool ok = (!update || lights_.upload(copy, lights.data(), ls)) && (!rebuild || grid_.upload(copy, grid.data(), gs));
	SDL_EndGPUCopyPass(copy);
	if (!ok) return false;
	if (update) uploadedLights_.swap(lights);
	if (rebuild)
	{
		uploadedBounds_.swap(bounds_);
		uploadedX_ = nx;
		uploadedY_ = ny;
	}
	return true;
}

bool ClusterBuilder::buildGrid(int nx, int ny, int slices)
{
	// Compressed rows: the first N+1 words are absolute offsets, followed by light indices.
	const size_t cells = size_t(nx) * ny * slices;
	auto visit = [&](const Bounds& b, auto emit) {
		for (int z = b.z0; z <= b.z1; ++z)
			for (int y = b.y0; y <= b.y1; ++y)
				for (int x = b.x0; x <= b.x1; ++x) emit((z * ny + y) * nx + x);
	};
	grid.assign(cells + 1, 0);
	for (const auto& b : bounds_) visit(b, [&](int i) { ++grid[i]; });
	size_t end = cells + 1;
	for (size_t i = 0; i < cells; ++i)
	{
		end += grid[i];
		if (end > UINT32_MAX / sizeof(uint32_t)) return false;
		grid[i] = uint32_t(end);
	}
	grid[cells] = uint32_t(end);
	grid.resize(end);
	for (size_t i = lights.size(); i-- > 0;)
		visit(bounds_[i], [&](int cell) { grid[--grid[cell]] = uint32_t(i); });
	return true;
}
