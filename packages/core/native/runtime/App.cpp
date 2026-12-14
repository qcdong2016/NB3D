#include "App.h"
#include "Camera.h"
#include "PipelineCache.h"
#include "ResourceCache.h"
#include "Scene.h"
#include "Texture2D.h"
#include <SDL3/SDL.h>
#include <algorithm>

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
	window_ = window;

	return true;
}

void App::addShutdownHook(void (*hook)())
{
	if (std::find(shutdownHooks_.begin(), shutdownHooks_.end(), hook) == shutdownHooks_.end())
		shutdownHooks_.push_back(hook);
}

void App::shutdown()
{
	sceneFramebuffers_.clear();
	camera_ = nullptr;
	scene_ = nullptr;
	for (const auto hook : shutdownHooks_) hook();
	PipelineCache::get().shutdown();
	ResourceCache::get().setDevice(nullptr);
	viewport_.clear();
	dragRegion_.clear();
	window_ = nullptr;
	fullscreen_ = false;
}

Node* App::sceneRoot()
{
	return scene_.get();
}

SharedPtr<Node> App::createScene()
{
	auto scene = makeShared<Scene>();
	scene->setPipelineCache(&PipelineCache::get());
	return scene;
}

bool App::setSceneFramebuffer(std::string elementId, Node* root, Camera* camera)
{
	if (!root && !camera)
	{
		sceneFramebuffers_.erase(elementId);
		return true;
	}
	auto* scene = dynamic_cast<Scene*>(root);
	if (elementId.empty() || !scene || scene == scene_.get() || !camera) return false;
	auto& viewport = sceneFramebuffers_[std::move(elementId)];
	viewport.scene = SharedPtr<Scene>(scene);
	viewport.camera = SharedPtr<Camera>(camera);
	viewport.dirty = true;
	return true;
}

void App::invalidateSceneFramebuffer(std::string elementId)
{
	if (const auto viewport = sceneFramebuffers_.find(elementId); viewport != sceneFramebuffers_.end())
		viewport->second.dirty = true;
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

void App::setWindowDragRegion(std::string elementId)
{
	dragRegion_ = std::move(elementId);
}

bool App::minimizeWindow()
{
	return window_ && SDL_MinimizeWindow(window_);
}

bool App::toggleWindowMaximized()
{
	return window_ && (windowMaximized() ? SDL_RestoreWindow(window_) : SDL_MaximizeWindow(window_));
}

bool App::windowMaximized() const
{
	return window_ && (SDL_GetWindowFlags(window_) & SDL_WINDOW_MAXIMIZED);
}

bool App::requestWindowClose()
{
	if (!window_) return false;
	SDL_Event event{};
	event.type = SDL_EVENT_WINDOW_CLOSE_REQUESTED;
	event.window.windowID = SDL_GetWindowID(window_);
	return SDL_PushEvent(&event);
}
