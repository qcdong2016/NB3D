#include "App.h"
#include "Scene.h"
#include "packages.generated.h"
#include "PipelineCache.h"
#include "ResourceCache.h"
#include "Texture2D.h"
#include "TextureImport.h"
#include "WindowCompositor.h"
#include <SDL3/SDL.h>
#include <algorithm>

void core_init(App& app)
{
	app.playSystems().renderUpdate.push_back([](Scene* scene, double seconds) {
		scene->updateRenderComponents(seconds);
	});
}

App::App() = default;
App::~App() = default;

App* App::get()
{
	static App app;
	return &app;
}

bool App::boot(SDL_GPUDevice* device, SDL_Window* window, WindowCompositor& compositor)
{
	ResourceCache::get().setDevice(device);
	const auto format = SDL_GetGPUSwapchainTextureFormat(device, window);
	auto& pipelines = PipelineCache::get();
	if (!pipelines.init(device, format))
		return false;
	for (auto init : packageInitializers) init(*this);
	mainViewport_ = makeShared<Viewport>();
	compositor_ = &compositor;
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
	compositor_ = nullptr;
	mainViewport_ = nullptr;
	for (const auto hook : shutdownHooks_) hook();
	shutdownHooks_.clear();
	playSystems_ = {};
	PipelineCache::get().shutdown();
	ResourceCache::get().setDevice(nullptr);
	dragRegion_.clear();
	window_ = nullptr;
}

Viewport* App::defaultViewport() const
{
	auto* window = compositor_ ? compositor_->windowViewport() : nullptr;
	return window ? window : mainViewport_.get();
}

InputContext* App::defaultInput() const
{
	auto* view = defaultViewport();
	return view ? view->getInput() : nullptr;
}

void App::setWindowViewport(Viewport* viewport)
{
	if (compositor_) compositor_->setViewport(viewport);
}

void App::clearResourceCache()
{
	ResourceCache::get().clear();
}

std::vector<double> App::transcodeImageKtx(std::string source, std::string destination, bool srgb, bool mipmaps,
		bool kaiser, bool border, bool preserveCoverage, float alphaCutoff, bool fade, int fadeStart, int fadeEnd)
{
	return importTexture(source, destination, {srgb, mipmaps, kaiser, border, preserveCoverage, alphaCutoff, fade, fadeStart, fadeEnd});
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

void App::setDefaultMaterial(StandardMaterial* material)
{
	PipelineCache::get().setDefaultMaterial(material);
}

void App::setPassShader(MaterialKind kind, PassShader* shader)
{
	PipelineCache::get().setPassShader(kind, shader);
}
