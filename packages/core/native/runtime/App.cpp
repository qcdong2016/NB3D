#include "App.h"
#include "Scene.h"
#include "ScriptSystem.h"
#include "packages.generated.h"
#include "PipelineCache.h"
#include "ResourceCache.h"
#include "Texture2D.h"
#include "TextureImport.h"
#include "WindowCompositor.h"
#include <SDL3/SDL.h>
#include <algorithm>

class RenderSystem final : public System
{
	void onUpdate(Game& game, UpdatePhase, double dt) override
	{
		game.scene()->updateRenderComponents(dt);
	}
};

void core_init(App& app)
{
	app.registerSystem<RenderSystem>({UpdatePhase::PreRender});
}

Game* App::currentGame() const
{
	if (current_) return current_;
	return games_.size() == 1 ? games_.front().get() : nullptr;
}

void App::update()
{
	const auto now = SDL_GetTicksNS();
	const double previewDelta = previewTime_.elapsed(now);
	if (games_.empty())
	{
		if (mainViewport_) static_cast<Scene*>(mainViewport_->sceneRoot())->updateRenderComponents(previewDelta);
		return;
	}
	// A frame-end callback can replace a game while iterating.
	const auto games = games_;
	for (const auto& game : games)
	{
		if (game->getState() != GameState::Running) continue;
		try
		{
			game->update(game->time_.elapsed(now));
			if (auto finish = game->frameEnded) finish();
		}
		catch (...)
		{
			// Script hosts can signal exceptions outside the std::exception hierarchy.
			auto fail = game->failed;
			if (!fail)
			{
				game->stop();
				throw;
			}
			try { throw; }
			catch (const std::exception& error) { fail(error.what()); }
			catch (...) { fail("Game update failed"); }
			game->stop();
		}
	}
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
	// Mount user scripts after all native systems start, before navigation on each fixed step.
	registerSystem<ScriptSystem>({UpdatePhase::PreFixedUpdate, UpdatePhase::Update}, -100);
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

void App::stopGames()
{
	while (!games_.empty()) games_.back()->stop();
}

void App::shutdown()
{
	stopGames();
	previewTime_ = {};
	compositor_ = nullptr;
	mainViewport_ = nullptr;
	for (const auto hook : shutdownHooks_) hook();
	shutdownHooks_.clear();
	registry_ = {};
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
