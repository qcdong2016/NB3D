#pragma once
#include "GpuObjects.h"
#include "math_types.hpp"
#include "Texture2D.h"
#include "RenderGraph.h"
#include <vector>

class PipelineCache;
class RenderSettings;
class Camera;
class Scene;
struct RenderView;
struct RenderList;

// Each viewport owns its intermediates, even when several views share one scene.
class PostProcess
{
public:
	static constexpr auto format = SDL_GPU_TEXTUREFORMAT_R16G16B16A16_FLOAT;
	SDL_GPUTexture* prepare(SDL_GPUDevice* device, uint32_t width, uint32_t height, const RenderSettings& settings, const Camera& camera);
	bool filterEnvironment(const Scene& scene, RenderView& view, PipelineCache& cache, SDL_GPUCommandBuffer* cmd);
	SDL_GPUTextureSamplerBinding environment() const { return {environment_->handle(), repeat_->handle()}; }
	bool needsDepth() const { return normals_ || fog_ || dof_ || temporal_; }
	bool beforeTransparent() const { return ssr_ || fog_; }
	Matrix jitter(const Matrix& vp) const;
	bool execute(PipelineCache& cache, SDL_GPUCommandBuffer* cmd, RenderView& view, const RenderList& list,
		const Camera& camera, const Matrix& unjittered, const RenderSettings& settings, bool opaque);
	SDL_GPUTexture* color() const { return current_->handle(); }
	bool getHasOcclusion() const { return occlusion_ && normals_ && ao_ && nearest_; }
	bool occlude(PipelineCache& cache, SDL_GPUCommandBuffer* cmd, SDL_GPUTexture* depth, const Camera& camera, const RenderSettings& settings);
	bool resolve(PipelineCache& cache, SDL_GPUCommandBuffer* cmd, SDL_GPUTexture* output,
		SDL_GPUTextureFormat outputFormat, const RenderSettings& settings);

	SDL_GPUTextureFormat sceneFormat() const { return sceneFormat_; }
	SDL_GPUTexture* normals() const { return normals_ ? normals_->handle() : nullptr; }
	SDL_GPUTextureSamplerBinding ao() const { return {ao_->handle(), nearest_->handle()}; }

private:
	RenderGraph graph_;
	SDL_GPUTextureFormat sceneFormat_ = SDL_GPU_TEXTUREFORMAT_INVALID;
	bool post_ = false, toneMap_ = false, ssr_ = false, fog_ = false, dof_ = false, temporal_ = false;
	bool hasHistory_ = false;
	unsigned sample_ = 0;
	Matrix previousVP_;
	const Camera* camera_ = nullptr;
	Texture2D* current_ = nullptr;
	SharedPtr<Texture2D> scratch_, history_[2], motion_, halfZ_, quarterZ_;
	struct Level
	{
		SharedPtr<Texture2D> down, up;
	};
	SharedPtr<Texture2D> scene_, occlusion_, normals_, ao_;
	struct Environment
	{
		Color zenith, horizon, ground;
		Vector4 panorama, sun, radiance;
	} baked_{};
	SDL_GPUTexture* source_ = nullptr;
	SharedPtr<Texture2D> environment_;
	SharedPtr<GpuSampler> repeat_, nearest_;
	SharedPtr<GpuSampler> sampler_;
	std::vector<Level> bloom_;
};
