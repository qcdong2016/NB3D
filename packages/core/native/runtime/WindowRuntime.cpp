#include "Profiler.h"
#include "WindowRuntime.h"
#include "WindowCompositor.h"
#include "Shader.h"
#include "App.h"
#include "Log.h"
#include "RenderStats.h"
#include "Ui.h"
#include "UiPipeline.h"
#include "InputRouter.h"
#include <SDL3/SDL.h>
#include <memory>
#include <stdexcept>
#include <tracy/Tracy.hpp>

#ifdef __APPLE__
std::function<void()> monitorWindowDoubleClick(SDL_Window* window, std::function<void(SDL_Point)> onDoubleClick);
#endif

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

bool handleEvents(NB3DUI::Ui& ui, InputRouter& router, const WindowCompositor& compositor,
	const WindowRuntime::HandleEscape& handleEscape, const WindowRuntime::CanClose& canClose, bool inputBlocked)
{
	auto syncFocus = [&] {
		return router.routeTo(inputBlocked ? InputTarget{} : ui.inputTarget(compositor.windowViewport()));
	};
	router.beginFrame();
	syncFocus();
	SDL_Event event;
	while (SDL_PollEvent(&event))
	{
		if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST) router.setWindowFocus(false);
		else if (event.type == SDL_EVENT_WINDOW_FOCUS_GAINED) router.setWindowFocus(true);
		if (event.type == SDL_EVENT_QUIT || event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED)
		{
			if (!inputBlocked && (!canClose || canClose())) return false;
			continue;
		}
		if (inputBlocked && ((event.type >= SDL_EVENT_KEY_DOWN && event.type <= SDL_EVENT_TEXT_INPUT) ||
			(event.type >= SDL_EVENT_MOUSE_MOTION && event.type <= SDL_EVENT_MOUSE_WHEEL)))
			continue;
		if (event.type == SDL_EVENT_KEY_DOWN && event.key.key == SDLK_ESCAPE && !ui.textFocused() && !ui.viewportFocused() &&
			!event.key.repeat && handleEscape && handleEscape())
			continue;
		// Controls may move focus, consume the event, or replace a viewport.
		const bool handled = ui.handle(event, router.capturesPointer());
		const bool changed = syncFocus();
		// Only an activation press belongs to a newly focused surface.
		if (!changed || event.type == SDL_EVENT_MOUSE_BUTTON_DOWN) router.dispatch(event, handled);
	}
	syncFocus();
	return true;
}

}

struct WindowRuntime::State
{
	Window window{nullptr, SDL_DestroyWindow};
	Device device{nullptr, SDL_DestroyGPUDevice};
	std::unique_ptr<NB3DUI::Ui> ui;
	WindowCompositor compositor;
	InputRouter router;
	unsigned frameLimit{};
	unsigned frameCount{};
	bool initialized{};
	bool claimed{};
	bool booted{};
	bool inputBlocked{};
	bool hitTest{};
#ifdef __APPLE__
	std::function<void()> removeClickMonitor;
#endif

	~State()
	{
#ifdef __APPLE__
		if (removeClickMonitor) removeClickMonitor();
#endif
		if (hitTest) SDL_SetWindowHitTest(window.get(), nullptr, nullptr);
		NB3D_PROFILE_SHUTDOWN();
		if (device) SDL_WaitForGPUIdle(device.get());
		router.routeTo({});
		ui.reset();
		compositor.setViewport(nullptr);
		if (booted) App::get()->shutdown();
		if (claimed) SDL_ReleaseWindowFromGPUDevice(device.get(), window.get());
		Shader::clearUiShaders();
		device.reset();
		window.reset();
		if (initialized) SDL_Quit();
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
#ifdef _WIN32
	const auto props = SDL_CreateProperties();
	if (!props) fail("Could not create GPU properties");
	// Tier 1 permits up to eight storage resources across all shader stages.
	const bool configured =
		SDL_SetBooleanProperty(props, SDL_PROP_GPU_DEVICE_CREATE_DEBUGMODE_BOOLEAN, false) &&
		SDL_SetBooleanProperty(props, SDL_PROP_GPU_DEVICE_CREATE_SHADERS_SPIRV_BOOLEAN, formats & SDL_GPU_SHADERFORMAT_SPIRV) &&
		SDL_SetBooleanProperty(props, SDL_PROP_GPU_DEVICE_CREATE_SHADERS_DXIL_BOOLEAN, formats & SDL_GPU_SHADERFORMAT_DXIL) &&
		SDL_SetBooleanProperty(props, SDL_PROP_GPU_DEVICE_CREATE_SHADERS_DXBC_BOOLEAN, formats & SDL_GPU_SHADERFORMAT_DXBC) &&
		SDL_SetBooleanProperty(props, SDL_PROP_GPU_DEVICE_CREATE_D3D12_ALLOW_FEWER_RESOURCE_SLOTS_BOOLEAN, true);
	if (configured) state->device.reset(SDL_CreateGPUDeviceWithProperties(props));
	SDL_DestroyProperties(props);
#else
	state->device.reset(SDL_CreateGPUDevice(formats, false, nullptr));
#endif
	auto* device = state->device.get();
	auto* window = state->window.get();
	if (!device || !SDL_ClaimWindowForGPUDevice(device, window)) fail("Could not initialize application GPU");
	state->claimed = true;
	state->booted = true;
	if (!App::get()->boot(device, window, state->compositor)) fail("Could not initialize scene");
	state->ui = std::make_unique<NB3DUI::Ui>(window, device);
	if (!NB3DUI::initPipeline(*state->ui, device, SDL_GetGPUSwapchainTextureFormat(device, window)))
		fail("Could not initialize UI");
	const SDL_HitTest hitTest = [](SDL_Window* window, const SDL_Point* point, void* userdata) {
		const auto& state = *static_cast<const State*>(userdata);
		if (state.inputBlocked || state.router.capturesPointer() || state.ui->pointerCaptured()) return SDL_HITTEST_NORMAL;
		const auto edge = resizeHit(window, *point);
		if (edge != SDL_HITTEST_NORMAL) return edge;
		return state.ui->windowDragContains(App::get()->windowDragRegion(), float(point->x), float(point->y))
			? SDL_HITTEST_DRAGGABLE : SDL_HITTEST_NORMAL;
	};
	if (borderless) state->hitTest = SDL_SetWindowHitTest(window, hitTest, state.get());
#ifdef __APPLE__
	// SDL drops mouse button events in Cocoa draggable regions.
	if (state->hitTest) state->removeClickMonitor = monitorWindowDoubleClick(window, [window, hitTest, data = state.get()](SDL_Point point) {
		if (hitTest(window, &point, data) == SDL_HITTEST_DRAGGABLE) App::get()->toggleWindowMaximized();
	});
#endif
	if (borderless && !state->hitTest) LOG_WARN("Window hit testing is unavailable: {}", SDL_GetError());
	state_ = std::move(state);
}

NB3DUI::Ui& WindowRuntime::ui()
{
	return *state_->ui;
}

bool WindowRuntime::step(const PrepareScene& prepareScene, const HandleEscape& handleEscape,
	const CanClose& canClose, bool inputBlocked, const std::function<void()>& update)
{
	auto& state = *state_;
	NB3D_PROFILE_BEGIN_EVENTS();
	if (inputBlocked && !state.inputBlocked) state.ui->cancelInput();
	state.inputBlocked = inputBlocked;
	if (!handleEvents(*state.ui, state.router, state.compositor, handleEscape, canClose, inputBlocked)) return false;
	state.ui->dispatchScrollEvents();
	// Poll input before simulation so a focus change applies in this very frame.
	Profiler::setScriptsActive(false);
	if (update) update();
	RenderStats::recording = {};
	auto& app = *App::get();
	if (!state.compositor.render(state.window.get(), state.device.get(), *state.ui, app.mainViewport(), prepareScene))
		throw std::runtime_error(std::string("Could not render frame: ") + SDL_GetError());
	NB3D_PROFILE_END_FRAME();
	FrameMark;
	if (!state.frameLimit || ++state.frameCount != state.frameLimit) return true;

	const auto scene = RenderStats::recording.scene();
	const auto overlay = RenderStats::recording.ui();
	LOG_INFO("Rendered {} frames. Scene: {} draws, {} triangles, {} lines. UI: {} draws, {} triangles.",
		state.frameCount, scene.draws, scene.triangles, scene.lines, overlay.draws, overlay.triangles);
	return false;
}
