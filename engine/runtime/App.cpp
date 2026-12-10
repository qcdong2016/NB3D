#include "App.h"
#include "Audio.h"
#include "Camera.h"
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
	AudioMixer::shutdown();
	PipelineCache::get().shutdown();
	ResourceCache::get().setDevice(nullptr);
	viewport_.clear();
	fullscreen_ = false;
}

Node* App::sceneRoot()
{
	return scene_.get();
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

bool App::setClipboardText(std::string text)
{
	return SDL_SetClipboardText(text.c_str());
}
