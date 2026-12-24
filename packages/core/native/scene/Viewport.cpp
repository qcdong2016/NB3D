#include "Viewport.h"
#include "Camera.h"
#include "Scene.h"
#include "Bvh.h"
#include "LODGroup.h"
#include "SkinnedMeshRenderer.h"
#include <algorithm>
#include <cmath>
#include <cglm/frustum.h>

Viewport::Viewport() : Viewport(makeShared<Scene>())
{
	scene_->setPipelineCache(&PipelineCache::get());
}

Viewport::Viewport(SharedPtr<Scene> scene, SharedPtr<InputContext> input) : input_(std::move(input)), scene_(std::move(scene)) {}

Viewport::~Viewport() = default;

SharedPtr<Viewport> Viewport::createView() const
{
	return makeShared<Viewport>(scene_);
}

void Viewport::shareScene(Viewport* source)
{
	if (!source || scene_.get() == source->scene_.get()) return;
	scene_ = source->scene_;
	requestUpdate();
}

Node* Viewport::sceneRoot() const
{
	return scene_.get();
}

RenderSettings* Viewport::getRenderSettings() const
{
	return scene_->renderSettings();
}

void Viewport::setRenderSettings(RenderSettings* settings)
{
	scene_->setRenderSettings(settings);
	requestUpdate();
}

void Viewport::setCamera(Camera* camera)
{
	camera_ = SharedPtr<Camera>(camera);
	requestUpdate();
}

void Viewport::setUpdateOnDemand(bool enabled)
{
	updateOnDemand_ = enabled;
	requestUpdate();
}

void Viewport::requestUpdate()
{
	dirty_ = true;
}

SDL_GPUTexture* Viewport::render(SDL_GPUDevice* device, SDL_GPUCommandBuffer* command,
	SDL_GPUTextureFormat format, uint32_t width, uint32_t height, SDL_GPUTexture* screen,
	const PrepareScene* prepare)
{
	if (!width || !height) return nullptr;
	input_->renderSize_ = {float(width), float(height)};
	const auto attachment = screen ? SDL_GPU_TEXTUREFORMAT_INVALID : format;
	if (updateOnDemand_ && !dirty_ && !screen && target_.matches(width, height, format))
		return target_.color();
	if (prepare && *prepare) (*prepare)(width, height);
	if (!camera_) return nullptr;
	const auto& settings = *getRenderSettings();
	auto& cache = *scene_->getPipelineCache();
	auto* sceneColor = post_.prepare(device, width, height, settings);
	if (!target_.resize(device, width, height, attachment, post_.getHasOcclusion())) return nullptr;
	auto* color = screen ? screen : target_.color();
	{
		PipelineCache::TargetScope target(cache, sceneColor ? PostProcess::format : format);
		dirty_ = !scene_->render(device, command, sceneColor ? sceneColor : color,
			target_.depth(), width, height, camera_.get(), post_);
	}
	if (!dirty_ && sceneColor)
		dirty_ = !post_.resolve(cache, command, color, format, settings);
	return dirty_ ? nullptr : color;
}

// Only render the requested rectangle, on release. Reading IDs after depth testing
// handles holes, overlapping meshes and posed vertices without CPU copies of assets.
std::vector<Node*> Viewport::pick(float x0, float y0, float x1, float y1)
{
	if (!camera_ || !camera_->ready() || !scene_ || !scene_->tree() ||
		!std::isfinite(x0) || !std::isfinite(x1) || !std::isfinite(y0) || !std::isfinite(y1)) return {};
	auto* cache = scene_->getPipelineCache();
	if (!cache || !cache->ready()) return {};
	auto* device = cache->device();
	const uint32_t w = camera_->width(), h = camera_->height();
	if (!w || !h) return {};
	auto pixel = [](float x, uint32_t size) {
		return std::min(size - 1, uint32_t(std::clamp(x, 0.f, 1.f) * size));
	};
	const uint32_t left = pixel(std::min(x0, x1), w), top = pixel(std::min(y0, y1), h);
	const uint32_t width = pixel(std::max(x0, x1), w) - left + 1;
	const uint32_t height = pixel(std::max(y0, y1), h) - top + 1;
	Matrix crop = Matrix::identity();
	crop._11 = float(w) / width;
	crop._22 = float(h) / height;
	crop._41 = (float(w) - 2.f * left) / width - 1.f;
	crop._42 = 1.f - (float(h) - 2.f * top) / height;
	Matrix vp = crop * camera_->proj(float(w) / h) * camera_->view();
	vec4 planes[6];
	glm_frustum_planes((vec4*)vp.v, planes);
	for (auto* skin : scene_->m_skinned) skin->markMoved();
	scene_->tree()->sync();
	std::vector<Drawable*> candidates;
	scene_->tree()->query(planes, candidates);
	const auto eye = camera_->position();
	const float scale = 0.5f / std::tan(camera_->fov * 0.5f);
	std::erase_if(candidates, [&](Drawable* drawable) {
		auto* mesh = dynamic_cast<MeshRenderer*>(drawable);
		auto* node = drawable->getNode();
		if (!mesh || !node || !(uint32_t(camera_->cullingMask) & (1u << node->layer())) ||
			mesh->getShadowCastingMode() == ShadowCastingMode::ShadowsOnly) return true;
		if (auto* group = dynamic_cast<LODGroup*>(mesh); group && !group->selectLOD(eye, scale, camera_.get())) return true;
		mesh->refreshRenderPasses();
		return false;
	});
	if (candidates.empty()) return {};

	// Align rows for transfer backends that require 256-byte pitches.
	const uint32_t pitch = (width + 63u) & ~63u;
	if (uint64_t(pitch) * height * sizeof(float) > UINT32_MAX) return {};
	RenderTarget target;
	if (!target.resize(device, width, height, SDL_GPU_TEXTUREFORMAT_R32_FLOAT)) return {};
	auto download = GpuTransferBuffer::create(device, pitch * height * sizeof(float), SDL_GPU_TRANSFERBUFFERUSAGE_DOWNLOAD);
	if (!download) return {};
	auto* cmd = SDL_AcquireGPUCommandBuffer(device);
	if (!cmd) return {};

	std::vector<Node*> nodes{nullptr};
	auto& ids = scene_->m_pickIds;
	for (auto* drawable : candidates)
	{
		auto* node = drawable->getNode();
		if (ids.emplace(node, uint32_t(nodes.size())).second) nodes.push_back(node);
	}
	const auto previousEye = scene_->m_eye;
	scene_->m_eye = eye;
	MeshInstanceBatches batches;
	batches.prepare(*scene_, device, cmd, candidates);
	SDL_GPUColorTargetInfo color{};
	color.texture = target.color();
	color.load_op = SDL_GPU_LOADOP_CLEAR;
	color.store_op = SDL_GPU_STOREOP_STORE;
	SDL_GPUDepthStencilTargetInfo depth{};
	depth.texture = target.depth();
	depth.clear_depth = 1;
	depth.load_op = SDL_GPU_LOADOP_CLEAR;
	depth.store_op = SDL_GPU_STOREOP_DONT_CARE;
	auto* pass = SDL_BeginGPURenderPass(cmd, &color, 1, &depth);
	if (pass)
	{
		batches.draw(cmd, pass, vp, candidates);
		for (auto* drawable : candidates)
			if (drawable->hasPass(RenderPassKind::Transparent))
				drawable->draw(cmd, pass, vp, RenderPassKind::Transparent);
		SDL_EndGPURenderPass(pass);
	}
	ids.clear();
	scene_->m_eye = previousEye;
	auto* copy = pass ? SDL_BeginGPUCopyPass(cmd) : nullptr;
	if (!copy)
	{
		SDL_CancelGPUCommandBuffer(cmd);
		return {};
	}
	const SDL_GPUTextureRegion source{target.color(), 0, 0, 0, 0, 0, width, height, 1};
	const SDL_GPUTextureTransferInfo destination{download->handle(), 0, pitch, height};
	SDL_DownloadFromGPUTexture(copy, &source, &destination);
	SDL_EndGPUCopyPass(copy);
	auto* fence = SDL_SubmitGPUCommandBufferAndAcquireFence(cmd);
	if (!fence) return {};
	const bool ready = SDL_WaitForGPUFences(device, true, &fence, 1);
	SDL_ReleaseGPUFence(device, fence);
	if (!ready) return {};
	auto* data = static_cast<const float*>(download->map(false));
	if (!data) return {};
	std::vector<Node*> result;
	for (uint32_t y = 0; y < height; ++y)
		for (uint32_t x = 0; x < width; ++x)
		{
			const auto id = uint32_t(data[y * pitch + x]);
			if (id && id < nodes.size() && nodes[id])
			{
				result.push_back(nodes[id]);
				nodes[id] = nullptr;
			}
		}
	download->unmap();
	return result;
}
