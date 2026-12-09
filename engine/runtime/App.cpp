#include "App.h"
#include "Camera.h"
#include "JsonReflect.h"
#include "PipelineCache.h"
#include "ResourceCache.h"
#include "Scene.h"
#include "Texture2D.h"
#include <SDL3/SDL.h>

App::App() = default;
App::~App() = default;

App* App::get()
{
	static App app;
	return &app;
}

bool App::boot(SDL_GPUDevice* device, SDL_Window* window)
{
	device_ = device;
	ResourceCache::get().setDevice(device);
	const auto format = SDL_GetGPUSwapchainTextureFormat(device, window);
	auto& pipelines = PipelineCache::get();
	if (!pipelines.init(device, format))
		return false;
	scene_ = makeShared<Scene>();
	scene_->setPipelineCache(&pipelines);

	return true;
}

void App::shutdown()
{
	camera_ = nullptr;
	scene_ = nullptr;
	PipelineCache::get().shutdown();
	ResourceCache::get().setDevice(nullptr);
	device_ = nullptr;
	viewport_.clear();
	fullscreen_ = false;
}

Node* App::sceneRoot()
{
	return scene_.get();
}

Node* App::loadScene(std::string path)
{
	if (!scene_) return nullptr;
	auto node = VibeJson::loadScene(path.c_str(), device_);
	if (!node) return nullptr;
	scene_->addChild(node.get());
	return node.get();
}

void App::setSceneViewport(std::string elementId)
{
	viewport_ = std::move(elementId);
}

void App::setSceneCamera(Camera* camera)
{
	camera_ = SharedPtr<Camera>(camera);
}

void App::clearResourceCache()
{
	ResourceCache::get().clear();
}

std::vector<double> App::transcodeImagePng(std::string source, std::string destination)
{
	return Texture2D::transcodePng(std::move(source), std::move(destination));
}
