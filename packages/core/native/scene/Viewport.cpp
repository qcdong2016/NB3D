#include "Viewport.h"
#include "App.h"
#include "Profiler.h"
#include "Camera.h"
#include "Scene.h"
#include "Bvh.h"
#include "LODGroup.h"
#include "SkinnedMeshRenderer.h"
#include <SDL3/SDL_timer.h>
#include <algorithm>
#include <stdexcept>
#include <cmath>
#include <cglm/frustum.h>

Viewport::Viewport() : Viewport(makeShared<Scene>())
{
	scene_->setPipelineCache(&PipelineCache::get());
}

Viewport::Viewport(SharedPtr<Scene> scene) : scene_(std::move(scene)) {}

Viewport::~Viewport()
{
	if (playRoot_) releasePlay();
}

SharedPtr<Viewport> Viewport::createView() const
{
	return makeShared<Viewport>(scene_);
}

void Viewport::shareScene(Viewport* source)
{
	if (playRoot_ || !source || scene_.get() == source->scene_.get()) return;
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

void Viewport::preparePlay(Node* root, Camera* camera)
{
	if (playRoot_ || !root || !camera || !root->contains(camera->getNode()))
		throw std::runtime_error("Invalid play scene");
	playRoot_.reset(root);
	scene_->addChild(root);
	setCamera(camera);
	input_->setEnabled(false);
	accumulator_ = 0;
}

void Viewport::startPlay()
{
	if (!playRoot_ || playing_) return;
	playing_ = true;
	paused_ = false;
	for (auto start : App::get()->playSystems().start) start(playRoot_.get(), camera_.get());
	input_->setEnabled(true);
	lastUpdate_ = SDL_GetTicksNS();
}

void Viewport::setPlayPaused(bool paused)
{
	if (!playing_ || paused_ == paused) return;
	paused_ = paused;
	input_->setEnabled(!paused);
	for (auto pause : App::get()->playSystems().pause) pause(scene_.get(), paused);
	lastUpdate_ = SDL_GetTicksNS();
}

void Viewport::stopPlay(bool transition)
{
	if (!playRoot_) return;
	playing_ = false;
	input_->setEnabled(false);
	for (auto stop : App::get()->playSystems().stop) stop(scene_.get(), transition);
}

void Viewport::releasePlay()
{
	if (!playRoot_) return;
	if (playing_) stopPlay(false);
	setCamera();
	while (scene_->childCount()) scene_->child(scene_->childCount() - 1)->removeFromParent();
	for (auto release : App::get()->playSystems().release) release(scene_.get());
	playRoot_ = nullptr;
}

void Viewport::updatePlay(const PlayCallbacks& callbacks)
{
	if (updating_) throw std::runtime_error("Recursive play update");
	if (playRoot_ && (!playing_ || paused_)) return;
	if (playRoot_ && (!callbacks.fixedUpdate || !callbacks.update || !callbacks.contact)) throw std::runtime_error("Missing play callbacks");
	struct UpdateScope {
		bool& flag;
		~UpdateScope() { flag = false; }
	} scope{updating_};
	updating_ = true;
	const auto now = SDL_GetTicksNS();
	const double dt = lastUpdate_ ? std::min((now - lastUpdate_) * 1e-9, 0.25) : 0;
	lastUpdate_ = now;
	const auto& systems = App::get()->playSystems();
	if (playRoot_)
	{
		NB3D_PROFILE_SCOPE(Scripts);
		constexpr double step = PlaySystems::fixedDelta;
		accumulator_ = std::min(accumulator_ + dt, step * 5);
		while (accumulator_ >= step)
		{
			struct FixedScope {
				InputContext* input;
				~FixedScope() { input->endFixedStep(); }
			} fixed{input_.get()};
			input_->beginFixedStep();
			callbacks.fixedUpdate(step);
			for (auto prepare : systems.beforePhysics) prepare(playRoot_.get(), step);
			for (auto simulate : systems.fixedUpdate) simulate(playRoot_.get(), step, callbacks);
			accumulator_ -= step;
		}
		callbacks.update(dt);
	}
	for (auto render : systems.renderUpdate) render(scene_.get(), dt);
	if (playing_)
		for (auto update : systems.update) update(camera_.get());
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
	if (screen) format = SDL_GPU_TEXTUREFORMAT_INVALID;
	if (updateOnDemand_ && !dirty_ && !screen && target_.matches(width, height, format))
		return target_.color();
	if (prepare && *prepare) (*prepare)(width, height);
	if (!camera_ || !target_.resize(device, width, height, format)) return nullptr;
	auto* color = screen ? screen : target_.color();
	dirty_ = !scene_->render(device, command, color, target_.depth(), width, height, camera_.get());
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
