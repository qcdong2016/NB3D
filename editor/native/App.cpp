#include "App.h"
#include "Camera.h"
#include "DebugRenderer.h"
#include "Gizmos.h"
#include "JsonReflect.h"
#include "PipelineCache.h"
#include "ResourceCache.h"
#include "Scene.h"
#include "Texture2D.h"
#include <SDL3/SDL.h>
#include <filesystem>
#include "App.generated.cpp.h"

App::App() = default;
App::~App() = default;

App* App::get()
{
	static App app;
	return &app;
}

bool App::boot(SDL_GPUDevice* device, SDL_Window* window, std::string editorAssets, std::string launchPath)
{
	device_ = device;
	editorAssets_ = std::move(editorAssets);
	launchPath_ = std::move(launchPath);
	ResourceCache::get().setDevice(device);
	const auto format = SDL_GetGPUSwapchainTextureFormat(device, window);
	auto& pipelines = PipelineCache::get();
	if (!pipelines.init(device, format))
		return false;
	scene_ = makeShared<Scene>();
	scene_->setName("场景");
	scene_->setPipelineCache(&pipelines);

	auto grid = debugMount(scene_.get(), device, format);
	auto handles = debugMount(scene_.get(), device, format);
	if (!grid || !handles)
		return false;
	grid->setEditorVisible(false);
	handles->setEditorVisible(false);
	grid_ = SharedPtr<DebugRenderer>(grid->getComponent<DebugRenderer>());
	gizmos_ = makeShared<Gizmos>(*handles->getComponent<DebugRenderer>());
	return true;
}

void App::shutdown()
{
	grid_ = nullptr;
	camera_ = nullptr;
	gizmos_ = nullptr;
	scene_ = nullptr;
	PipelineCache::get().shutdown();
	ResourceCache::get().setDevice(nullptr);
	device_ = nullptr;
	viewport_.clear();
}

void App::prepareViewport()
{
	grid_->addGrid(60.f, 1.f, Color::bytes(62, 62, 72));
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

Gizmos* App::sceneGizmos()
{
	return gizmos_.get();
}

std::string App::editorAsset(std::string path) const
{
	return (std::filesystem::path(editorAssets_) / path).string();
}


std::string App::launchPath() const
{
	return launchPath_;
}

void App::clearResourceCache()
{
	ResourceCache::get().clear();
}

std::vector<double> App::transcodeImagePng(std::string source, std::string destination)
{
	return Texture2D::transcodePng(std::move(source), std::move(destination));
}
