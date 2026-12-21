#include "Viewport.h"
#include "Camera.h"
#include "Scene.h"

Viewport::Viewport() : Viewport(makeShared<Scene>())
{
	scene_->setPipelineCache(&PipelineCache::get());
}

Viewport::Viewport(SharedPtr<Scene> scene) : scene_(std::move(scene)) {}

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

void Viewport::updateRenderComponents(double seconds)
{
	if (scene_) scene_->updateRenderComponents(seconds);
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
	if (screen) format = SDL_GPU_TEXTUREFORMAT_INVALID;
	if (updateOnDemand_ && !dirty_ && !screen && target_.matches(width, height, format))
		return target_.color();
	if (prepare && *prepare) (*prepare)(width, height);
	if (!camera_ || !target_.resize(device, width, height, format)) return nullptr;
	auto* color = screen ? screen : target_.color();
	dirty_ = !scene_->render(device, command, color, target_.depth(), width, height, camera_.get());
	return dirty_ ? nullptr : color;
}
