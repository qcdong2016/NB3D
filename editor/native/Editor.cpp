#include "Editor.h"
#include "App.h"
#include "Emit.h"
#include "Log.h"
#include "RenderStats.h"
#include "Scene.h"
#include "Texture2D.h"
#include "Ui.h"
#include "UiPipeline.h"
#include <SDL3/SDL.h>
#include <algorithm>
#include <cmath>
#include <filesystem>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <tracy/Tracy.hpp>

namespace {

using Window = std::unique_ptr<SDL_Window, decltype(&SDL_DestroyWindow)>;
using Device = std::unique_ptr<SDL_GPUDevice, decltype(&SDL_DestroyGPUDevice)>;

bool handleEvents(VibeUI::Ui& ui)
{
	SDL_Event event;
	while (SDL_PollEvent(&event))
	{
		if (event.type == SDL_EVENT_QUIT || event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED)
			return false;
		if (event.type == SDL_EVENT_KEY_DOWN && event.key.key == SDLK_ESCAPE && !ui.textFocused() &&
			!event.key.repeat && emit<bool>("onUiEscape"))
			continue;
		ui.handle(event);
	}
	return true;
}

bool renderFrame(SDL_Window* window, SDL_GPUDevice* device, VibeUI::Ui& ui, SharedPtr<Texture2D>& viewport)
{
	auto* command = SDL_AcquireGPUCommandBuffer(device);
	if (!command)
		return false;
	SDL_GPUTexture* swapchain = nullptr;
	uint32_t width = 0, height = 0;
	if (!SDL_WaitAndAcquireGPUSwapchainTexture(command, window, &swapchain, &width, &height))
	{
		SDL_CancelGPUCommandBuffer(command);
		return false;
	}
	if (!swapchain || !width || !height)
	{
		SDL_CancelGPUCommandBuffer(command);
		return true;
	}

	std::unique_ptr<SDL_GPUCommandBuffer, decltype(&SDL_SubmitGPUCommandBuffer)> frame(command, SDL_SubmitGPUCommandBuffer);
	auto* app = App::get();
	ui.setViewportTexture(0, nullptr);
	ui.layout();
	if (const auto* node = ui.findElement(app->sceneViewport()))
	{
		const auto rect = ui.boundingRect(*node);
		if (rect.w > 0 && rect.h > 0)
		{
			const auto scale = ui.displayScale();
			const auto w = uint32_t(std::clamp(std::round(rect.w * scale), 1.f, float(width)));
			const auto h = uint32_t(std::clamp(std::round(rect.h * scale), 1.f, float(height)));
			if (!viewport || viewport->width() != w || viewport->height() != h)
			{
				SDL_GPUTextureCreateInfo info{};
				info.type = SDL_GPU_TEXTURETYPE_2D;
				info.format = SDL_GetGPUSwapchainTextureFormat(device, window);
				info.usage = SDL_GPU_TEXTUREUSAGE_COLOR_TARGET | SDL_GPU_TEXTUREUSAGE_SAMPLER;
				info.width = w;
				info.height = h;
				info.layer_count_or_depth = 1;
				info.num_levels = 1;
				viewport = Texture2D::create(device, info);
			}
			const int element = node->id;
			app->prepareViewport();
			emit("onScenePrepare", w, h);
			if (viewport && app->scene()->render(device, command, viewport->handle(), w, h, app->camera()))
				ui.setViewportTexture(element, viewport->handle());
		}
	}

	SDL_GPUColorTargetInfo color{};
	color.texture = swapchain;
	color.load_op = SDL_GPU_LOADOP_CLEAR;
	color.store_op = SDL_GPU_STOREOP_STORE;
	color.clear_color = {0.055f, 0.055f, 0.055f, 1.f};
	if (auto* pass = SDL_BeginGPURenderPass(command, &color, 1, nullptr))
		SDL_EndGPURenderPass(pass);
	ui.render(command, swapchain, width, height);
	return SDL_SubmitGPUCommandBuffer(frame.release());
}

}

struct Editor::State
{
	Window window{nullptr, SDL_DestroyWindow};
	Device device{nullptr, SDL_DestroyGPUDevice};
	std::unique_ptr<VibeUI::Ui> ui;
	SharedPtr<Texture2D> viewport;
	std::filesystem::path previousDirectory;
	unsigned frameLimit{};
	unsigned frameCount{};
	bool initialized{};
	bool claimed{};
	bool booted{};

	~State()
	{
		if (device) SDL_WaitForGPUIdle(device.get());
		ui.reset();
		viewport = nullptr;
		if (booted) App::get()->shutdown();
		if (claimed) SDL_ReleaseWindowFromGPUDevice(device.get(), window.get());
		device.reset();
		window.reset();
		if (initialized) SDL_Quit();
		if (!previousDirectory.empty())
		{
			std::error_code error;
			std::filesystem::current_path(previousDirectory, error);
			if (error) LOG_ERROR("Could not restore working directory: {}", error.message());
		}
	}
};

Editor::Editor() = default;
Editor::~Editor() = default;

void Editor::start(const std::string& assets, const std::string& project, unsigned frames)
{
	static std::once_flag logging;
	std::call_once(logging, [] { LOG_INIT(); });
	auto state = std::make_unique<State>();
	state->frameLimit = frames;
	state->previousDirectory = std::filesystem::current_path();
	const auto assetPath = std::filesystem::absolute(assets);
	const auto launchPath = project.empty() ? std::string{} : std::filesystem::absolute(project).generic_string();
	std::filesystem::current_path(assetPath);

	auto fail = [](const char* message) {
		throw std::runtime_error(std::string(message) + ": " + SDL_GetError());
	};
	if (!SDL_Init(SDL_INIT_VIDEO)) fail("Could not initialize SDL");
	state->initialized = true;
	SDL_SetHint(SDL_HINT_IME_IMPLEMENTED_UI, "composition");
	SDL_SetHint(SDL_HINT_MOUSE_FOCUS_CLICKTHROUGH, "1");
	SDL_SetHint(SDL_HINT_TOUCH_MOUSE_EVENTS, "0");
	state->window.reset(SDL_CreateWindow("Vibe Editor", 1280, 720,
		SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY));
	if (!state->window) fail("Could not create editor window");
	state->device.reset(SDL_CreateGPUDevice(SDL_GPU_SHADERFORMAT_SPIRV | SDL_GPU_SHADERFORMAT_DXIL |
		SDL_GPU_SHADERFORMAT_MSL, false, nullptr));
	auto* device = state->device.get();
	auto* window = state->window.get();
	if (!device || !SDL_ClaimWindowForGPUDevice(device, window)) fail("Could not initialize editor GPU");
	state->claimed = true;
	state->booted = true;
	if (!App::get()->boot(device, window, assetPath.string(), launchPath)) fail("Could not initialize editor scene");
	state->ui = std::make_unique<VibeUI::Ui>(window, device);
	if (!VibeUI::initPipeline(*state->ui, device, SDL_GetGPUSwapchainTextureFormat(device, window)))
		fail("Could not initialize editor UI");
	state_ = std::move(state);
}

VibeUI::Ui& Editor::ui()
{
	return *state_->ui;
}

bool Editor::step()
{
	auto& state = *state_;
	if (!handleEvents(*state.ui)) return false;
	state.ui->dispatchScrollEvents();
	RenderStats::recording = {};
	if (!renderFrame(state.window.get(), state.device.get(), *state.ui, state.viewport))
		throw std::runtime_error(std::string("Could not render editor frame: ") + SDL_GetError());
	FrameMark;
	if (!state.frameLimit || ++state.frameCount != state.frameLimit) return true;

	const auto scene = RenderStats::recording.scene();
	const auto overlay = RenderStats::recording.ui();
	LOG_INFO("Rendered {} frames. Scene: {} draws, {} triangles, {} lines. UI: {} draws, {} triangles.",
		state.frameCount, scene.draws, scene.triangles, scene.lines, overlay.draws, overlay.triangles);
	if (!overlay.draws || (!App::get()->sceneViewport().empty() && !scene.draws))
		throw std::runtime_error("Editor frame is missing UI or scene draws");
	return false;
}
