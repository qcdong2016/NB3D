#include "WindowRuntime.h"
#include "Shader.h"
#include "App.h"
#include "Log.h"
#include "RenderStats.h"
#include "Scene.h"
#include "Ui.h"
#include "UiPipeline.h"
#include <SDL3/SDL.h>
#include <algorithm>
#include <cmath>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <tracy/Tracy.hpp>

namespace {

using Window = std::unique_ptr<SDL_Window, decltype(&SDL_DestroyWindow)>;
using Device = std::unique_ptr<SDL_GPUDevice, decltype(&SDL_DestroyGPUDevice)>;

SDL_HitTestResult resizeHit(SDL_Window* window, const SDL_Point& point)
{
	if (SDL_GetWindowFlags(window) & (SDL_WINDOW_MAXIMIZED | SDL_WINDOW_FULLSCREEN)) return SDL_HITTEST_NORMAL;
	int width, height;
	if (!SDL_GetWindowSize(window, &width, &height)) return SDL_HITTEST_NORMAL;
	constexpr int border = 5;
	const bool left = point.x < border, right = point.x >= width - border;
	if (point.y < border) return left ? SDL_HITTEST_RESIZE_TOPLEFT : right ? SDL_HITTEST_RESIZE_TOPRIGHT : SDL_HITTEST_RESIZE_TOP;
	if (point.y >= height - border)
		return left ? SDL_HITTEST_RESIZE_BOTTOMLEFT : right ? SDL_HITTEST_RESIZE_BOTTOMRIGHT : SDL_HITTEST_RESIZE_BOTTOM;
	return left ? SDL_HITTEST_RESIZE_LEFT : right ? SDL_HITTEST_RESIZE_RIGHT : SDL_HITTEST_NORMAL;
}

bool handleEvents(VibeUI::Ui& ui, const WindowRuntime::HandleEscape& handleEscape,
	const WindowRuntime::CanClose& canClose, bool inputBlocked)
{
	SDL_Event event;
	while (SDL_PollEvent(&event))
	{
		if (event.type == SDL_EVENT_QUIT || event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED)
		{
			if (!inputBlocked && (!canClose || canClose())) return false;
			continue;
		}
		if (inputBlocked && ((event.type >= SDL_EVENT_KEY_DOWN && event.type <= SDL_EVENT_TEXT_INPUT) ||
			(event.type >= SDL_EVENT_MOUSE_MOTION && event.type <= SDL_EVENT_MOUSE_WHEEL)))
			continue;
		if (event.type == SDL_EVENT_KEY_DOWN && event.key.key == SDLK_ESCAPE && !ui.textFocused() &&
			!event.key.repeat && handleEscape && handleEscape())
			continue;
		ui.handle(event);
	}
	return true;
}

void renderSceneFramebuffers(SDL_GPUDevice* device, SDL_GPUCommandBuffer* command, SDL_GPUTextureFormat format,
	VibeUI::Ui& ui, uint32_t width, uint32_t height)
{
	const auto scale = ui.displayScale();
	for (auto& [id, preview] : App::get()->sceneFramebuffers())
	{
		const auto* node = ui.findElement(id);
		if (!node) continue;
		const auto rect = ui.boundingRect(*node);
		if (rect.w <= 0 || rect.h <= 0) continue;
		const auto w = uint32_t(std::clamp(std::round(rect.w * scale), 1.f, float(width)));
		const auto h = uint32_t(std::clamp(std::round(rect.h * scale), 1.f, float(height)));
		auto& target = preview.target;
		if (!target.matches(w, h, format))
		{
			preview.dirty = true;
			if (!target.resize(device, w, h, format)) continue;
		}
		if (preview.dirty)
			preview.dirty = !preview.scene->render(device, command, target.color(), target.depth(), w, h, preview.camera.get());
		if (!preview.dirty) ui.setViewportTexture(node->id, target.color());
	}
}

bool renderFrame(SDL_Window* window, SDL_GPUDevice* device, VibeUI::Ui& ui, Framebuffer& framebuffer,
	const WindowRuntime::PrepareScene& prepareScene)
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
	ui.clearViewportTextures();
	ui.layout();
	const bool fullscreen = app->sceneFullscreen();
	const auto format = SDL_GetGPUSwapchainTextureFormat(device, window);
	if (const auto* node = fullscreen ? nullptr : ui.findElement(app->sceneViewport()))
	{
		const auto rect = ui.boundingRect(*node);
		if (rect.w > 0 && rect.h > 0)
		{
			const auto scale = ui.displayScale();
			const auto w = uint32_t(std::clamp(std::round(rect.w * scale), 1.f, float(width)));
			const auto h = uint32_t(std::clamp(std::round(rect.h * scale), 1.f, float(height)));
			const int element = node->id;
			if (prepareScene) prepareScene(w, h);
			if (framebuffer.resize(device, w, h, format) &&
				app->scene()->render(device, command, framebuffer.color(), framebuffer.depth(), w, h, app->camera()))
				ui.setViewportTexture(element, framebuffer.color());
		}
	}

	renderSceneFramebuffers(device, command, format, ui, width, height);
	bool sceneRendered = false;
	if (fullscreen)
	{
		if (prepareScene) prepareScene(width, height);
		sceneRendered = framebuffer.resize(device, width, height, SDL_GPU_TEXTUREFORMAT_INVALID) &&
			app->scene()->render(device, command, swapchain, framebuffer.depth(), width, height, app->camera());
	}
	if (!sceneRendered)
	{
		SDL_GPUColorTargetInfo color{};
		color.texture = swapchain;
		color.load_op = SDL_GPU_LOADOP_CLEAR;
		color.store_op = SDL_GPU_STOREOP_STORE;
		color.clear_color = {0.055f, 0.055f, 0.058f, 1.f};
		if (auto* pass = SDL_BeginGPURenderPass(command, &color, 1, nullptr))
			SDL_EndGPURenderPass(pass);
	}
	ui.render(command, swapchain, width, height);
	return SDL_SubmitGPUCommandBuffer(frame.release());
}

}

struct WindowRuntime::State
{
	Window window{nullptr, SDL_DestroyWindow};
	Device device{nullptr, SDL_DestroyGPUDevice};
	std::unique_ptr<VibeUI::Ui> ui;
	Framebuffer framebuffer;
	unsigned frameLimit{};
	unsigned frameCount{};
	bool initialized{};
	bool claimed{};
	bool booted{};
	bool inputBlocked{};
	bool hitTest{};

	~State()
	{
		if (hitTest) SDL_SetWindowHitTest(window.get(), nullptr, nullptr);
		if (device) SDL_WaitForGPUIdle(device.get());
		ui.reset();
		framebuffer = {};
		if (booted) App::get()->shutdown();
		if (claimed) SDL_ReleaseWindowFromGPUDevice(device.get(), window.get());
		device.reset();
		window.reset();
		if (initialized) SDL_Quit();
		Shader::clearBuiltins();
	}
};

WindowRuntime::WindowRuntime() = default;
WindowRuntime::~WindowRuntime() = default;

void WindowRuntime::start(const char* title, int width, int height, unsigned frames, bool borderless)
{
	initializeLogging();
	auto state = std::make_unique<State>();
	state->frameLimit = frames;
	auto fail = [](const char* message) {
		throw std::runtime_error(std::string(message) + ": " + SDL_GetError());
	};
	const auto formats = Shader::formats();
	if (!formats) throw std::runtime_error("No compiled shaders were supplied");
	if (!SDL_Init(SDL_INIT_VIDEO)) fail("Could not initialize SDL");
	state->initialized = true;
	SDL_SetHint(SDL_HINT_IME_IMPLEMENTED_UI, "composition");
	SDL_SetHint(SDL_HINT_MOUSE_FOCUS_CLICKTHROUGH, "1");
	SDL_SetHint(SDL_HINT_TOUCH_MOUSE_EVENTS, "0");
	state->window.reset(SDL_CreateWindow(title, width, height,
		SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY | (borderless ? SDL_WINDOW_BORDERLESS : 0)));
	if (!state->window) fail("Could not create application window");
	state->device.reset(SDL_CreateGPUDevice(formats, false, nullptr));
	auto* device = state->device.get();
	auto* window = state->window.get();
	if (!device || !SDL_ClaimWindowForGPUDevice(device, window)) fail("Could not initialize application GPU");
	state->claimed = true;
	state->booted = true;
	if (!App::get()->boot(device, window)) fail("Could not initialize scene");
	state->ui = std::make_unique<VibeUI::Ui>(window, device);
	if (!VibeUI::initPipeline(*state->ui, device, SDL_GetGPUSwapchainTextureFormat(device, window)))
		fail("Could not initialize UI");
	if (borderless) state->hitTest = SDL_SetWindowHitTest(window, [](SDL_Window* window, const SDL_Point* point, void* userdata) {
		const auto& state = *static_cast<const State*>(userdata);
		if (state.inputBlocked || state.ui->pointerCaptured()) return SDL_HITTEST_NORMAL;
		const auto edge = resizeHit(window, *point);
		if (edge != SDL_HITTEST_NORMAL) return edge;
		return state.ui->windowDragContains(App::get()->windowDragRegion(), float(point->x), float(point->y))
			? SDL_HITTEST_DRAGGABLE : SDL_HITTEST_NORMAL;
	}, state.get());
	if (borderless && !state->hitTest) LOG_WARN("Window hit testing is unavailable: {}", SDL_GetError());
	state_ = std::move(state);
}

VibeUI::Ui& WindowRuntime::ui()
{
	return *state_->ui;
}

bool WindowRuntime::step(const PrepareScene& prepareScene, const HandleEscape& handleEscape,
	const CanClose& canClose, bool inputBlocked)
{
	auto& state = *state_;
	if (inputBlocked && !state.inputBlocked) state.ui->cancelInput();
	state.inputBlocked = inputBlocked;
	if (!handleEvents(*state.ui, handleEscape, canClose, inputBlocked)) return false;
	state.ui->dispatchScrollEvents();
	RenderStats::recording = {};
	if (!renderFrame(state.window.get(), state.device.get(), *state.ui, state.framebuffer, prepareScene))
		throw std::runtime_error(std::string("Could not render frame: ") + SDL_GetError());
	FrameMark;
	if (!state.frameLimit || ++state.frameCount != state.frameLimit) return true;

	const auto scene = RenderStats::recording.scene();
	const auto overlay = RenderStats::recording.ui();
	LOG_INFO("Rendered {} frames. Scene: {} draws, {} triangles, {} lines. UI: {} draws, {} triangles.",
		state.frameCount, scene.draws, scene.triangles, scene.lines, overlay.draws, overlay.triangles);
	return false;
}
